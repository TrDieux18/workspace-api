import { WsException } from '@nestjs/websockets';
import { describe, expect, it, vi } from 'vitest';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';
import { RealtimeGateway } from './realtime.gateway';

describe('RealtimeGateway', () => {
  const createDeps = () => {
    const realtimeEvents = new RealtimeEventsService();
    const workspaceAccess = {
      verifyAccess: vi.fn().mockResolvedValue({ id: 'ws-1' }),
    };
    const presenceService = {
      heartbeat: vi.fn().mockResolvedValue({
        ok: true,
        serverTime: 1000,
        ttlMs: 70_000,
        onlineUserIds: ['u-1'],
      }),
      getWorkspacePresence: vi.fn().mockResolvedValue({
        onlineUserIds: ['u-1'],
        lastSeenByUserId: {},
        ttlMs: 70_000,
      }),
      markOffline: vi.fn().mockResolvedValue({ ok: true, onlineUserIds: [] }),
    };
    const chatService = {
      sendMessage: vi.fn().mockResolvedValue({ id: 'msg-1', content: 'Hello' }),
      deleteMessage: vi.fn().mockResolvedValue({ ok: true, messageId: 'msg-1' }),
      markAsRead: vi.fn().mockResolvedValue({ ok: true }),
    };

    const gateway = new RealtimeGateway(
      realtimeEvents,
      workspaceAccess as never,
      presenceService as never,
      chatService as never,
    );

    const emittedToRoom: Array<{ room: string; event: string; payload: unknown }> = [];
    gateway.server = {
      to: vi.fn((room: string) => ({
        emit: vi.fn((event: string, payload: unknown) => {
          emittedToRoom.push({ room, event, payload });
        }),
      })),
    } as never;
    gateway.afterInit();

    const makeSocket = (id: string, ticket?: string) =>
      ({
        id,
        data: {},
        handshake: { auth: ticket ? { ticket } : {}, query: {} },
        join: vi.fn().mockResolvedValue(undefined),
        leave: vi.fn().mockResolvedValue(undefined),
        emit: vi.fn(),
        disconnect: vi.fn(),
        to: vi.fn(() => ({ emit: vi.fn() })),
      }) as never;

    return {
      realtimeEvents,
      workspaceAccess,
      presenceService,
      chatService,
      gateway,
      emittedToRoom,
      makeSocket,
    };
  };

  it('validates single-use WS ticket on connection and rejects replay', async () => {
    const { gateway, realtimeEvents, makeSocket } = createDeps();
    const { ticket } = await realtimeEvents.issueWsTicket('u-1');

    const firstClient = makeSocket('sock-1', ticket);
    await gateway.handleConnection(firstClient);
    expect((firstClient as { data: { userId?: string } }).data.userId).toBe('u-1');
    expect((firstClient as { join: ReturnType<typeof vi.fn> }).join).toHaveBeenCalledWith(
      'user:u-1',
    );

    // Reusing the same single-use ticket must be rejected
    const replayClient = makeSocket('sock-2', ticket);
    await gateway.handleConnection(replayClient);
    expect(
      (replayClient as { disconnect: ReturnType<typeof vi.fn> }).disconnect,
    ).toHaveBeenCalledWith(true);
  });

  it('keeps user online across multi-tab disconnect until last tab closes', async () => {
    const { gateway, realtimeEvents, presenceService, makeSocket } = createDeps();
    const t1 = await realtimeEvents.issueWsTicket('u-1');
    const t2 = await realtimeEvents.issueWsTicket('u-1');

    const tab1 = makeSocket('tab-1', t1.ticket);
    const tab2 = makeSocket('tab-2', t2.ticket);

    await gateway.handleConnection(tab1);
    await gateway.handleConnection(tab2);

    await gateway.handleWorkspaceJoin(tab1, { workspaceId: 'ws-1' });
    await gateway.handleWorkspaceJoin(tab2, { workspaceId: 'ws-1' });

    // First tab closes -> user still has tab2 open, must NOT mark offline
    await gateway.handleDisconnect(tab1);
    expect(presenceService.markOffline).not.toHaveBeenCalled();

    // Last tab closes -> mark offline immediately
    await gateway.handleDisconnect(tab2);
    expect(presenceService.markOffline).toHaveBeenCalledWith('ws-1', 'u-1');
  });

  it('forwards RealtimeEventsService chat, presence, and notification events to Socket.IO rooms', () => {
    const { realtimeEvents, emittedToRoom } = createDeps();

    realtimeEvents.emitNotification('u-1', { id: 'n-1' });
    realtimeEvents.emitWorkspaceChat('ws-1', {
      action: 'created',
      workspaceId: 'ws-1',
      messageId: 'm-1',
    });
    realtimeEvents.emitWorkspacePresence('ws-1', {
      workspaceId: 'ws-1',
      userId: 'u-1',
      status: 'online',
      lastSeenAt: new Date().toISOString(),
      onlineUserIds: ['u-1'],
    });

    expect(emittedToRoom).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ room: 'user:u-1', event: 'notification:new' }),
        expect.objectContaining({ room: 'ws:ws-1', event: 'chat:message' }),
        expect.objectContaining({ room: 'ws:ws-1', event: 'presence:updated' }),
      ]),
    );

    realtimeEvents.emitWorkspaceChat('ws-1', {
      action: 'pinned',
      workspaceId: 'ws-1',
      messageId: 'm-1',
      isPinned: true,
    });
    expect(emittedToRoom).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ room: 'ws:ws-1', event: 'chat:pinned' }),
      ]),
    );
  });

  it('throttles excessive chat:send events per user with WsException', async () => {
    const { gateway, realtimeEvents, makeSocket } = createDeps();
    const { ticket } = await realtimeEvents.issueWsTicket('u-spam');
    const client = makeSocket('sock-spam', ticket);
    await gateway.handleConnection(client);
    await gateway.handleWorkspaceJoin(client, { workspaceId: 'ws-1' });

    for (let i = 0; i < 20; i++) {
      await gateway.handleChatSend(client, {
        workspaceId: 'ws-1',
        content: `Message ${i}`,
      });
    }

    await expect(
      gateway.handleChatSend(client, {
        workspaceId: 'ws-1',
        content: 'Message 21 (spam)',
      }),
    ).rejects.toThrow(WsException);
  });
});
