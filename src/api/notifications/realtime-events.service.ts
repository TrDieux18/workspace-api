import { Injectable, type MessageEvent } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';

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

/** In-memory SSE event bus for user notifications and workspace activity updates. */
@Injectable()
export class RealtimeEventsService {
  private readonly stream$ = new Subject<InternalRealtimeEvent>();

  emitNotification(userId: string, payload: unknown): void {
    this.stream$.next({ kind: 'notification', userId, payload });
  }

  emitWorkspaceActivity(
    workspaceId: string,
    payload: WorkspaceActivityEvent,
  ): void {
    this.stream$.next({ kind: 'activity', workspaceId, payload });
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
