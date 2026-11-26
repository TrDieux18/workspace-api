import { ActivityStatus, NotificationPreferenceType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { OverdueCronService } from './overdue-cron.service';

describe('OverdueCronService', () => {
  it('marks overdue activities, deduplicates 24h alerts, and notifies via email', async () => {
    const now = new Date('2026-11-26T10:00:00.000Z');
    const pastDeadline = new Date('2026-11-26T08:00:00.000Z');
    const soonDeadline = new Date('2026-11-26T20:00:00.000Z');

    const prisma = {
      activity: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'act-overdue',
            workspaceId: 'ws-1',
            name: 'Nộp báo cáo',
            status: ActivityStatus.in_progress,
            endTime: pastDeadline,
            assignees: [{ userId: 'u-1' }, { userId: 'u-2' }],
            workspace: { name: 'Lab' },
          },
          {
            id: 'act-soon',
            workspaceId: 'ws-1',
            name: 'Chuẩn bị slide',
            status: ActivityStatus.new,
            endTime: soonDeadline,
            assignees: [{ userId: 'u-1' }],
            workspace: { name: 'Lab' },
          },
        ]),
        update: vi.fn().mockResolvedValue({}),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([
          {
            userId: 'u-2',
            type: 'task_overdue',
            data: { activityId: 'act-overdue' },
          },
        ]),
      },
    };

    const notificationsService = {
      notifyUser: vi
        .fn()
        .mockResolvedValue({ skipped: false, emailSent: true }),
    };

    const cron = new OverdueCronService(
      prisma as never,
      notificationsService as never,
    );

    const summary = await cron.checkUpcomingAndOverdueTasks(now);

    expect(summary).toEqual({
      checkedCount: 2,
      markedOverdueCount: 1,
      notifiedCount: 2,
      emailSentCount: 2,
    });
    expect(prisma.activity.update).toHaveBeenCalledWith({
      where: { id: 'act-overdue' },
      data: { status: ActivityStatus.overdue },
    });
    // u-2 was already notified for act-overdue within 24h -> skipped, only u-1 (overdue + soon) notified
    expect(notificationsService.notifyUser).toHaveBeenCalledTimes(2);
    expect(notificationsService.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        preferenceType: NotificationPreferenceType.task_due,
        sendEmail: true,
      }),
    );
  });
});
