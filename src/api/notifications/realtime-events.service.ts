import { randomUUID } from 'node:crypto';
import {
  Injectable,
  type MessageEvent,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';
import { CacheService } from '@/cache/cache.service';

const REALTIME_CHANNEL = 'ptit:realtime:events';
const WS_TICKET_TTL_SECONDS = 30;

export interface WorkspaceActivityEvent {
  action: 'created' | 'updated' | 'moved' | 'deleted' | 'commented';
  activityId: string;
  workspaceId: string;
  actorId: string;
  commentId?: string;
}

export interface WorkspaceChatEvent {
  action: 'created' | 'deleted' | 'pinned';
  workspaceId: string;
  messageId: string;
  isPinned?: boolean;
  message?: unknown;
}

export interface WorkspacePresenceEvent {
  workspaceId: string;
  userId: string;
  status: 'online' | 'offline';
  lastSeenAt: string;
  onlineUserIds: string[];
}

export type InternalRealtimeEvent =
  | { kind: 'notification'; userId: string; payload: unknown }
  | {
      kind: 'activity';
      workspaceId: string;
      payload: WorkspaceActivityEvent;
    }
  | {
      kind: 'chat';
      workspaceId: string;
      payload: WorkspaceChatEvent;
    }
  | {
      kind: 'presence';
      workspaceId: string;
      payload: WorkspacePresenceEvent;
    };

interface PubSubEnvelope {
  origin: string;
  event: InternalRealtimeEvent;
}

/** In-memory SSE event bus with Valkey/Redis Pub/Sub sync across instances. */
@Injectable()
export class RealtimeEventsService implements OnModuleInit {
  private readonly stream$ = new Subject<InternalRealtimeEvent>();
  private readonly instanceId = randomUUID();
  private readonly fallbackTickets = new Map<
    string,
    { userId: string; expiresAt: number }
  >();

  constructor(@Optional() private readonly cacheService?: CacheService) {}

  async onModuleInit() {
    await this.cacheService?.subscribe(REALTIME_CHANNEL, (raw) => {
      try {
        const parsed = JSON.parse(raw) as PubSubEnvelope;
        if (parsed?.origin && parsed.origin !== this.instanceId && parsed.event) {
          this.stream$.next(parsed.event);
        }
      } catch {
        // Ignore malformed Pub/Sub payloads
      }
    });
  }

  emitNotification(userId: string, payload: unknown): void {
    const event: InternalRealtimeEvent = {
      kind: 'notification',
      userId,
      payload,
    };
    this.stream$.next(event);
    void this.cacheService?.publish(
      REALTIME_CHANNEL,
      JSON.stringify({ origin: this.instanceId, event }),
    );
  }

  emitWorkspaceActivity(
    workspaceId: string,
    payload: WorkspaceActivityEvent,
  ): void {
    this.publishEvent({ kind: 'activity', workspaceId, payload });
  }

  emitWorkspaceChat(workspaceId: string, payload: WorkspaceChatEvent): void {
    this.publishEvent({ kind: 'chat', workspaceId, payload });
  }

  emitWorkspacePresence(
    workspaceId: string,
    payload: WorkspacePresenceEvent,
  ): void {
    this.publishEvent({ kind: 'presence', workspaceId, payload });
  }

  private publishEvent(event: InternalRealtimeEvent): void {
    this.stream$.next(event);
    void this.cacheService?.publish(
      REALTIME_CHANNEL,
      JSON.stringify({ origin: this.instanceId, event }),
    );
  }

  /** Subscribes to all local + Pub/Sub synced realtime events (used by WebSocket gateway). */
  onEvent(handler: (event: InternalRealtimeEvent) => void): () => void {
    const subscription = this.stream$.subscribe(handler);
    return () => subscription.unsubscribe();
  }

  /** Issues a short-lived single-use ticket for WebSocket authentication. */
  async issueWsTicket(
    userId: string,
  ): Promise<{ ticket: string; expiresInSeconds: number }> {
    const ticket = randomUUID();
    if (this.cacheService) {
      await this.cacheService.setTransient(
        `ws:ticket:${ticket}`,
        { userId },
        WS_TICKET_TTL_SECONDS,
      );
    } else {
      this.fallbackTickets.set(ticket, {
        userId,
        expiresAt: Date.now() + WS_TICKET_TTL_SECONDS * 1000,
      });
    }
    return { ticket, expiresInSeconds: WS_TICKET_TTL_SECONDS };
  }

  /** Validates and consumes a WebSocket ticket atomically (single-use). */
  async consumeWsTicket(ticket: string): Promise<{ userId: string } | null> {
    if (!ticket) return null;
    if (this.cacheService) {
      return this.cacheService.consumeTransient<{ userId: string }>(
        `ws:ticket:${ticket}`,
      );
    }

    const entry = this.fallbackTickets.get(ticket);
    this.fallbackTickets.delete(ticket);
    if (!entry || Date.now() > entry.expiresAt) {
      return null;
    }
    return { userId: entry.userId };
  }

  subscribeUser(
    userId: string,
    workspaceId?: string,
    heartbeatMs = 25000,
  ): Observable<MessageEvent> {
    const userEvents$ = this.stream$.pipe(
      filter((event) => {
        if (event.kind === 'notification') {
          return event.userId === userId;
        }
        return Boolean(workspaceId && event.workspaceId === workspaceId);
      }),
      map(
        (event): MessageEvent => ({
          type: event.kind,
          data: event.payload as object,
        }),
      ),
    );

    const heartbeat$ = interval(heartbeatMs).pipe(
      map(
        (): MessageEvent => ({
          type: 'ping',
          data: { ts: Date.now() },
        }),
      ),
    );

    return merge(userEvents$, heartbeat$);
  }
}
