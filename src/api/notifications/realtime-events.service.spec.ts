import type { MessageEvent } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { RealtimeEventsService } from './realtime-events.service';

describe('RealtimeEventsService', () => {
  it('delivers user-scoped notifications and workspace-scoped activity events without cross-talk', () => {
    const bus = new RealtimeEventsService();
    const user1Events: MessageEvent[] = [];
    const user2Events: MessageEvent[] = [];

    const sub1 = bus.subscribeUser('u-1', 'ws-1', 60_000).subscribe((evt) => {
      user1Events.push(evt);
    });
    const sub2 = bus.subscribeUser('u-2', 'ws-2', 60_000).subscribe((evt) => {
      user2Events.push(evt);
    });

    bus.emitNotification('u-1', { id: 'notif-1', title: 'Ping u-1' });
    bus.emitWorkspaceActivity('ws-1', {
      action: 'moved',
      activityId: 'act-1',
      workspaceId: 'ws-1',
      actorId: 'u-3',
    });

    expect(user1Events).toEqual([
      { type: 'notification', data: { id: 'notif-1', title: 'Ping u-1' } },
      {
        type: 'activity',
        data: {
          action: 'moved',
          activityId: 'act-1',
          workspaceId: 'ws-1',
          actorId: 'u-3',
        },
      },
    ]);
    expect(user2Events).toEqual([]);

    sub1.unsubscribe();
    sub2.unsubscribe();
  });

  it('dispatches chat/presence events to onEvent listeners and enforces single-use WS tickets', async () => {
    const bus = new RealtimeEventsService();
    const received: string[] = [];
    const unsub = bus.onEvent((evt) => {
      received.push(evt.kind);
    });

    bus.emitWorkspaceChat('ws-1', {
      action: 'created',
      workspaceId: 'ws-1',
      messageId: 'm-1',
    });
    bus.emitWorkspacePresence('ws-1', {
      workspaceId: 'ws-1',
      userId: 'u-1',
      status: 'online',
      lastSeenAt: new Date().toISOString(),
      onlineUserIds: ['u-1'],
    });
    expect(received).toEqual(['chat', 'presence']);
    unsub();

    const issued = await bus.issueWsTicket('u-42');
    expect(issued.expiresInSeconds).toBe(30);
    await expect(bus.consumeWsTicket(issued.ticket)).resolves.toEqual({
      userId: 'u-42',
    });
    await expect(bus.consumeWsTicket(issued.ticket)).resolves.toBeNull();
  });
});
