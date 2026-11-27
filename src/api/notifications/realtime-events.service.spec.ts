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
});
