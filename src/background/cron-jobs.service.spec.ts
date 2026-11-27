import { ConflictException } from '@nestjs/common';
import {
  ActivityStatus,
  NotificationPreferenceType,
  SemesterStatus,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CronJobsService } from './cron-jobs.service';

function createService(overrides?: {
  prisma?: Record<string, unknown>;
  notificationsService?: Record<string, unknown>;
  overdueCronService?: Record<string, unknown>;
  schedulerRegistry?: Record<string, unknown>;
}) {
  const prisma = overrides?.prisma ?? {};
  const notificationsService = overrides?.notificationsService ?? {
    notifyUser: vi.fn().mockResolvedValue({ skipped: false, emailSent: true }),
  };
  const overdueCronService = overrides?.overdueCronService ?? {
    checkUpcomingAndOverdueTasks: vi.fn().mockResolvedValue({
      checkedCount: 1,
      markedOverdueCount: 1,
      movedStageCount: 0,
      notifiedCount: 1,
      emailSentCount: 1,
    }),
  };
  const schedulerRegistry = overrides?.schedulerRegistry ?? {
    getCronJob: vi.fn().mockReturnValue({
      isActive: true,
      nextDate: () => ({ toISO: () => '2026-11-27T01:00:00.000+07:00' }),
      start: vi.fn(),
      stop: vi.fn().mockResolvedValue(undefined),
    }),
  };

  return {
    service: new CronJobsService(
      prisma as never,
      notificationsService as never,
      overdueCronService as never,
      schedulerRegistry as never,
    ),
    notificationsService,
    overdueCronService,
    schedulerRegistry,
  };
}

describe('CronJobsService', () => {
  it('syncSemesterStatuses transitions Upcoming -> Ongoing and Ongoing -> Completed', async () => {
    const now = new Date('2026-11-27T00:05:00.000Z');
    const prisma = {
      semester: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'sem-1',
            name: 'Fall 2026',
            startDate: new Date('2026-09-01T00:00:00.000Z'),
            endDate: new Date('2026-12-31T23:59:59.000Z'),
            status: SemesterStatus.Upcoming,
          },
          {
            id: 'sem-2',
            name: 'Summer 2026',
            startDate: new Date('2026-05-01T00:00:00.000Z'),
            endDate: new Date('2026-08-31T23:59:59.000Z'),
            status: SemesterStatus.Ongoing,
          },
          {
            id: 'sem-3',
            name: 'Spring 2027',
            startDate: new Date('2027-01-05T00:00:00.000Z'),
            endDate: new Date('2027-04-30T23:59:59.000Z'),
            status: SemesterStatus.Upcoming,
          },
        ]),
        update: vi.fn().mockResolvedValue({}),
      },
    };

    const { service } = createService({ prisma });
    const result = await service.syncSemesterStatuses(now);

    expect(result.checkedCount).toBe(3);
    expect(result.updatedCount).toBe(2);
    expect(result.transitions).toEqual([
      {
        id: 'sem-1',
        name: 'Fall 2026',
        from: SemesterStatus.Upcoming,
        to: SemesterStatus.Ongoing,
      },
      {
        id: 'sem-2',
        name: 'Summer 2026',
        from: SemesterStatus.Ongoing,
        to: SemesterStatus.Completed,
      },
    ]);
    expect(prisma.semester.update).toHaveBeenCalledTimes(2);
  });

  it('remindTomorrowExams consolidates multiple sessions per matched user and deduplicates 24h', async () => {
    const now = new Date('2026-11-27T00:00:00.000Z'); // 07:00 Asia/Ho_Chi_Minh -> tomorrow = 2026-11-28
    const prisma = {
      examSchedule: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'ex-1',
            examSession: 1,
            subjectCode: 'WEB206',
            room: 'P301',
            className: 'WD19301',
            lecturer: 'anhnv',
            examiner1: 'linhnt',
            examiner2: null,
          },
          {
            id: 'ex-2',
            examSession: 2,
            subjectCode: 'MOB104',
            room: 'P302',
            className: 'MD19201',
            lecturer: 'anhnv',
            examiner1: null,
            examiner2: null,
          },
        ]),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'u-1',
            name: 'Nguyen Van Anh',
            username: 'anhnv',
            email: 'anhnv@ptit.edu.vn',
          },
          {
            id: 'u-2',
            name: 'Nguyen Thi Linh',
            username: 'linhnt',
            email: 'linhnt@ptit.edu.vn',
          },
        ]),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([
          {
            userId: 'u-2',
            data: { targetDate: '2026-11-28' },
          },
        ]),
      },
    };

    const { service, notificationsService } = createService({ prisma });
    const result = await service.remindTomorrowExams(now);

    expect(result).toEqual({
      targetDate: '2026-11-28',
      examsCount: 2,
      matchedUsersCount: 2,
      notifiedCount: 1,
      emailSentCount: 1,
    });
    expect(notificationsService.notifyUser).toHaveBeenCalledTimes(1);
    expect(notificationsService.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        title: 'Lịch thi ngày 2026-11-28 (2 ca)',
        type: 'exam_reminder',
        sendEmail: true,
      }),
    );
  });

  it('sendWeeklyDigest skips opted-out and empty users and notifies active users', async () => {
    const now = new Date('2026-11-30T01:00:00.000Z');
    const prisma = {
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'u-1',
            name: 'An',
            notificationPreferences: [{ enabled: true }],
          },
          {
            id: 'u-opted-out',
            name: 'Binh',
            notificationPreferences: [{ enabled: false }],
          },
          {
            id: 'u-empty',
            name: 'Chi',
            notificationPreferences: [],
          },
        ]),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      activityAssignee: {
        findMany: vi.fn().mockResolvedValue([
          {
            userId: 'u-1',
            activity: {
              id: 'a-1',
              status: ActivityStatus.in_progress,
              endTime: new Date('2026-12-02T01:00:00.000Z'),
              updatedAt: new Date('2026-11-29T01:00:00.000Z'),
            },
          },
          {
            userId: 'u-1',
            activity: {
              id: 'a-2',
              status: ActivityStatus.completed,
              endTime: new Date('2026-11-28T01:00:00.000Z'),
              updatedAt: new Date('2026-11-28T01:00:00.000Z'),
            },
          },
        ]),
      },
    };

    const { service, notificationsService } = createService({ prisma });
    const result = await service.sendWeeklyDigest(now);

    expect(result).toEqual({
      eligibleUsersCount: 2,
      notifiedCount: 1,
      emailSentCount: 1,
      skippedEmptyCount: 1,
    });
    expect(notificationsService.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        type: 'weekly_digest',
        preferenceType: NotificationPreferenceType.weekly_newsletter,
        data: {
          overdueCount: 0,
          dueNext7DaysCount: 1,
          inProgressCount: 1,
          completedLast7DaysCount: 1,
        },
      }),
    );
  });

  it('cleanupOldNotifications deletes expired soft-removed and read rows', async () => {
    const prisma = {
      notification: {
        deleteMany: vi
          .fn()
          .mockResolvedValueOnce({ count: 5 })
          .mockResolvedValueOnce({ count: 12 }),
      },
    };

    const { service } = createService({ prisma });
    const result = await service.cleanupOldNotifications(
      new Date('2026-11-27T00:00:00.000Z'),
    );

    expect(result).toEqual({
      deletedSoftRemovedCount: 5,
      deletedOldReadCount: 12,
      totalDeleted: 17,
    });
  });

  it('supports manual runJobNow, guards overlapping runs with ConflictException, and toggles cron job state', async () => {
    let resolvePending: (() => void) | undefined;
    const overdueCronService = {
      checkUpcomingAndOverdueTasks: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePending = () =>
              resolve({
                checkedCount: 2,
                markedOverdueCount: 0,
                movedStageCount: 0,
                notifiedCount: 0,
                emailSentCount: 0,
              });
          }),
      ),
    };

    const cronJobMock = {
      isActive: true,
      nextDate: () => ({ toISO: () => '2026-11-27T02:00:00.000+07:00' }),
      start: vi.fn(),
      stop: vi.fn().mockImplementation(async () => {
        cronJobMock.isActive = false;
      }),
    };

    const { service } = createService({
      overdueCronService,
      schedulerRegistry: {
        getCronJob: vi.fn().mockReturnValue(cronJobMock),
      },
    });

    const firstRunPromise = service.runJobNow('task-deadlines', true);
    await expect(service.runJobNow('task-deadlines')).rejects.toThrow(
      ConflictException,
    );

    resolvePending?.();
    const firstResult = await firstRunPromise;
    expect(firstResult.result).toEqual({
      checkedCount: 2,
      markedOverdueCount: 0,
      movedStageCount: 0,
      notifiedCount: 0,
      emailSentCount: 0,
    });
    expect(firstResult.job.lastStatus).toBe('success');

    const paused = await service.toggleJob('task-deadlines');
    expect(cronJobMock.stop).toHaveBeenCalledTimes(1);
    expect(paused.active).toBe(false);

    cronJobMock.start.mockImplementation(() => {
      cronJobMock.isActive = true;
    });
    const resumed = await service.toggleJob('task-deadlines');
    expect(cronJobMock.start).toHaveBeenCalledTimes(1);
    expect(resumed.active).toBe(true);
  });
});
