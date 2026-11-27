import {
  ActivityStatus,
  NotificationPreferenceType,
  StageGroupStatus,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { OverdueCronService } from './overdue-cron.service';

describe('OverdueCronService', () => {
  it('filters completed stages, moves overdue tasks to OVERDUE stage, writes log, and deduplicates 24h alerts', async () => {
    const now = new Date('2026-11-26T10:00:00.000Z');
    const pastDeadline = new Date('2026-11-26T08:00:00.000Z');
    const soonDeadline = new Date('2026-11-26T20:00:00.000Z');

    const prisma = {
      activity: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'act-overdue',
            workspaceId: 'ws-1',
            stageId: 'stage-doing',
            name: 'Nộp báo cáo',
            status: ActivityStatus.in_progress,
            endTime: pastDeadline,
            stage: { id: 'stage-doing', title: 'Đang làm' },
            assignees: [{ userId: 'u-1' }, { userId: 'u-2' }],
            workspace: { name: 'Lab' },
          },
          {
            id: 'act-soon',
            workspaceId: 'ws-1',
            stageId: 'stage-doing',
            name: 'Chuẩn bị slide',
            status: ActivityStatus.new,
            endTime: soonDeadline,
            stage: { id: 'stage-doing', title: 'Đang làm' },
            assignees: [{ userId: 'u-1' }],
            workspace: { name: 'Lab' },
          },
        ]),
        update: vi.fn().mockResolvedValue({}),
      },
      stage: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'stage-overdue', workspaceId: 'ws-1', title: 'OVERDUE' },
        ]),
      },
      activityLog: {
        create: vi.fn().mockResolvedValue({}),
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

    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { not: ActivityStatus.completed },
          OR: [
            { stageId: null },
            {
              stage: {
                isCompleted: false,
                stageGroup: {
                  notIn: [StageGroupStatus.done, StageGroupStatus.closed],
                },
              },
            },
          ],
        }),
      }),
    );

    expect(summary).toEqual({
      checkedCount: 2,
      markedOverdueCount: 1,
      movedStageCount: 1,
      notifiedCount: 2,
      emailSentCount: 2,
    });

    expect(prisma.activity.update).toHaveBeenCalledWith({
      where: { id: 'act-overdue' },
      data: {
        status: ActivityStatus.overdue,
        stageId: 'stage-overdue',
      },
    });
    expect(prisma.activityLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.activityLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          activityId: 'act-overdue',
          action: 'UPDATED',
          metadata: { type: 'AUTO_OVERDUE', automated: true },
        }),
      }),
    );

    // u-2 was already notified for act-overdue within 24h -> skipped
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
