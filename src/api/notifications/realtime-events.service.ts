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

export interface WorkspaceActivityEvent {
  action: 'created' | 'updated' | 'moved' | 'deleted' | 'commented';
  activityId: string;
  workspaceId: string;
  actorId: string;
}

type InternalRealtimeEvent =
  | { kind: 'notification'; userId: string; payload: unknown }
  | {
      kind: 'activity';
      workspaceId: string;
      payload: WorkspaceActivityEvent;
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
    const event: InternalRealtimeEvent = {
      kind: 'activity',
      workspaceId,
      payload,
    };
    this.stream$.next(event);
    void this.cacheService?.publish(
      REALTIME_CHANNEL,
      JSON.stringify({ origin: this.instanceId, event }),
    );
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
