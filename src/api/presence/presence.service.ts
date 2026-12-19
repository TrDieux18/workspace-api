import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { WorkspaceMemberStatus } from '@prisma/client';
import { CacheService } from '@/cache/cache.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { PrismaService } from '@/prisma/prisma.service';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';

export const PRESENCE_TTL_MS = 70_000;
export const PRESENCE_SWEEP_INTERVAL_MS = 20_000;
const PRESENCE_ZSET_KEY_EXPIRE_SECONDS = 300;
const LAST_SEEN_TTL_SECONDS = 7 * 24 * 60 * 60;

@Injectable()
export class PresenceService implements OnModuleInit, OnModuleDestroy {
  private readonly activeWorkspaces = new Set<string>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly cacheService: CacheService,
    private readonly workspaceAccess: WorkspaceAccessService,
    private readonly prisma: PrismaService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
  ) {}

  onModuleInit() {
    const isTestEnv =
      process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
    if (!isTestEnv && !this.sweepTimer) {
      this.sweepTimer = setInterval(() => {
        void this.sweepExpired();
      }, PRESENCE_SWEEP_INTERVAL_MS);
      this.sweepTimer.unref?.();
    }
  }

  onModuleDestroy() {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private presenceKey(workspaceId: string): string {
    return `presence:ws:${workspaceId}`;
  }

  private lastSeenKey(userId: string): string {
    return `presence:lastSeen:${userId}`;
  }

  /**
   * Facebook Ping-Heart: refreshes sliding TTL (70s) and only broadcasts
   * a WebSocket/SSE transition when the user shifts from offline -> online.
   */
  async heartbeat(
    workspaceId: string,
    userId: string,
    skipAccessCheck = false,
  ) {
    if (!skipAccessCheck) {
      await this.workspaceAccess.verifyAccess(workspaceId, userId);
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const key = this.presenceKey(workspaceId);
    const cutoff = now - PRESENCE_TTL_MS;

    const currentOnline = await this.cacheService.zrangeByScore(
      key,
      cutoff,
      '+inf',
    );
    const wasOnline = currentOnline.includes(userId);

    this.activeWorkspaces.add(workspaceId);
    await Promise.all([
      this.cacheService.zadd(
        key,
        now,
        userId,
        PRESENCE_ZSET_KEY_EXPIRE_SECONDS,
      ),
      this.cacheService.setTransient(
        this.lastSeenKey(userId),
        nowIso,
        LAST_SEEN_TTL_SECONDS,
      ),
    ]);

    const onlineUserIds = await this.cacheService.zrangeByScore(
      key,
      cutoff,
      '+inf',
    );

    if (!wasOnline) {
      this.realtimeEvents?.emitWorkspacePresence(workspaceId, {
        workspaceId,
        userId,
        status: 'online',
        lastSeenAt: nowIso,
        onlineUserIds,
      });
    }

    return {
      ok: true,
      serverTime: now,
      ttlMs: PRESENCE_TTL_MS,
      onlineUserIds,
    };
  }

  /** Immediately marks a user offline (last tab closed or explicit logout/switch). */
  async markOffline(workspaceId: string, userId: string) {
    const nowIso = new Date().toISOString();
    const key = this.presenceKey(workspaceId);
    const removed = await this.cacheService.zrem(key, userId);
    await this.cacheService.setTransient(
      this.lastSeenKey(userId),
      nowIso,
      LAST_SEEN_TTL_SECONDS,
    );

    const cutoff = Date.now() - PRESENCE_TTL_MS;
    const onlineUserIds = await this.cacheService.zrangeByScore(
      key,
      cutoff,
      '+inf',
    );

    if (onlineUserIds.length === 0) {
      this.activeWorkspaces.delete(workspaceId);
    }

    if (removed > 0) {
      this.realtimeEvents?.emitWorkspacePresence(workspaceId, {
        workspaceId,
        userId,
        status: 'offline',
        lastSeenAt: nowIso,
        onlineUserIds,
      });
    }

    return { ok: true, onlineUserIds };
  }

  /** Returns currently online users + recorded lastSeenAt timestamps for a workspace. */
  async getWorkspacePresence(
    workspaceId: string,
    userId: string,
    skipAccessCheck = false,
  ) {
    if (!skipAccessCheck) {
      await this.workspaceAccess.verifyAccess(workspaceId, userId);
    }

    const now = Date.now();
    const cutoff = now - PRESENCE_TTL_MS;
    const key = this.presenceKey(workspaceId);

    await this.sweepWorkspace(workspaceId, cutoff, now);
    const onlineUserIds = await this.cacheService.zrangeByScore(
      key,
      cutoff,
      '+inf',
    );

    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId, status: WorkspaceMemberStatus.active },
      select: { userId: true },
    });

    const lastSeenEntries = await Promise.all(
      members.map(async (member) => {
        const lastSeen = await this.cacheService.getTransient<string>(
          this.lastSeenKey(member.userId),
        );
        return [member.userId, lastSeen] as const;
      }),
    );

    const lastSeenByUserId: Record<string, string> = {};
    for (const [memberId, ts] of lastSeenEntries) {
      if (ts) {
        lastSeenByUserId[memberId] = ts;
      }
    }

    return {
      onlineUserIds,
      lastSeenByUserId,
      ttlMs: PRESENCE_TTL_MS,
    };
  }

  /** Sweeps expired heartbeats across active workspaces and broadcasts offline events. */
  async sweepExpired(now = Date.now()): Promise<void> {
    const cutoff = now - PRESENCE_TTL_MS;
    const workspaceIds = Array.from(this.activeWorkspaces);
    await Promise.all(
      workspaceIds.map((wsId) => this.sweepWorkspace(wsId, cutoff, now)),
    );
  }

  private async sweepWorkspace(
    workspaceId: string,
    cutoff: number,
    now: number,
  ): Promise<void> {
    const key = this.presenceKey(workspaceId);
    const expiredUsers = await this.cacheService.zremRangeByScore(
      key,
      '-inf',
      cutoff,
    );
    if (expiredUsers.length === 0) return;

    const onlineUserIds = await this.cacheService.zrangeByScore(
      key,
      cutoff,
      '+inf',
    );
    if (onlineUserIds.length === 0) {
      this.activeWorkspaces.delete(workspaceId);
    }

    const lastSeenAt = new Date(now).toISOString();
    for (const expiredUserId of expiredUsers) {
      await this.cacheService.setTransient(
        this.lastSeenKey(expiredUserId),
        lastSeenAt,
        LAST_SEEN_TTL_SECONDS,
      );
      this.realtimeEvents?.emitWorkspacePresence(workspaceId, {
        workspaceId,
        userId: expiredUserId,
        status: 'offline',
        lastSeenAt,
        onlineUserIds,
      });
    }
  }
}
