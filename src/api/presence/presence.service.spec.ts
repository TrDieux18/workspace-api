import { describe, expect, it, vi } from 'vitest';
import { CacheService } from '@/cache/cache.service';
import { PRESENCE_TTL_MS, PresenceService } from './presence.service';

describe('PresenceService (Facebook Ping-Heart)', () => {
  const createDeps = () => {
    const cacheService = new CacheService();
    const workspaceAccess = {
      verifyAccess: vi.fn().mockResolvedValue({ id: 'ws-1', ownerId: 'u-1', members: [] }),
    };
    const prisma = {
      workspaceMember: {
        findMany: vi.fn().mockResolvedValue([
          { userId: 'u-1' },
          { userId: 'u-2' },
        ]),
      },
    };
    const realtimeEvents = {
      emitWorkspacePresence: vi.fn(),
    };

    const service = new PresenceService(
      cacheService,
      workspaceAccess as never,
      prisma as never,
      realtimeEvents as never,
    );

    return { cacheService, workspaceAccess, prisma, realtimeEvents, service };
  };

  it('broadcasts online only on offline -> online transition, not repeated heartbeats', async () => {
    const { service, realtimeEvents, workspaceAccess } = createDeps();

    const first = await service.heartbeat('ws-1', 'u-1');
    expect(first.ok).toBe(true);
    expect(first.onlineUserIds).toContain('u-1');
    expect(workspaceAccess.verifyAccess).toHaveBeenCalledWith('ws-1', 'u-1');
    expect(realtimeEvents.emitWorkspacePresence).toHaveBeenCalledTimes(1);
    expect(realtimeEvents.emitWorkspacePresence).toHaveBeenCalledWith(
      'ws-1',
      expect.objectContaining({
        workspaceId: 'ws-1',
        userId: 'u-1',
        status: 'online',
      }),
    );

    // Second heartbeat within TTL must extend TTL without emitting duplicate online event
    const second = await service.heartbeat('ws-1', 'u-1');
    expect(second.onlineUserIds).toContain('u-1');
    expect(realtimeEvents.emitWorkspacePresence).toHaveBeenCalledTimes(1);
  });

  it('marks user offline immediately and sweeps expired heartbeats after TTL', async () => {
    const { service, cacheService, realtimeEvents } = createDeps();

    await service.heartbeat('ws-1', 'u-1');
    await service.heartbeat('ws-1', 'u-2');
    expect(realtimeEvents.emitWorkspacePresence).toHaveBeenCalledTimes(2);

    // Explicit offline for u-1
    const offlineRes = await service.markOffline('ws-1', 'u-1');
    expect(offlineRes.onlineUserIds).toEqual(['u-2']);
    expect(realtimeEvents.emitWorkspacePresence).toHaveBeenLastCalledWith(
      'ws-1',
      expect.objectContaining({
        userId: 'u-1',
        status: 'offline',
        onlineUserIds: ['u-2'],
      }),
    );

    // Advance beyond PRESENCE_TTL_MS to expire u-2
    const future = Date.now() + PRESENCE_TTL_MS + 1000;
    await service.sweepExpired(future);

    expect(realtimeEvents.emitWorkspacePresence).toHaveBeenLastCalledWith(
      'ws-1',
      expect.objectContaining({
        userId: 'u-2',
        status: 'offline',
        onlineUserIds: [],
      }),
    );

    const remaining = await cacheService.zrangeByScore(
      'presence:ws:ws-1',
      '-inf',
      '+inf',
    );
    expect(remaining).toEqual([]);
  });
});
