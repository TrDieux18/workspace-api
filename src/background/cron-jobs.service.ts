import { Injectable, Logger, NotFoundException, OnModuleInit, Optional, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression, SchedulerRegistry } from '@nestjs/schedule';
import {
  ActivityStatus,
  NotificationPreferenceType,
  SemesterStatus,
} from '@prisma/client';
import { CacheService } from '@/cache/cache.service';
import { PrismaService } from '@/prisma/prisma.service';
import { NotificationsService } from '@/api/notifications/notifications.service';
import { OverdueCronService } from './overdue-cron.service';

export const CRON_TIMEZONE = 'Asia/Ho_Chi_Minh';

export type CronJobName =
  | 'task-deadlines'
  | 'semester-status-sync'
  | 'exam-schedule-reminder'
  | 'weekly-digest'
  | 'notification-cleanup';

export type CronRunStatus = 'idle' | 'running' | 'success' | 'error';

interface CronJobDefinition {
  name: CronJobName;
  label: string;
  description: string;
  cronExpression: string;
  scheduleLabel: string;
}

interface CronRuntimeState {
  lastStatus: CronRunStatus;
  lastRunAt: string | null;
  lastDurationMs: number | null;
  runCount: number;
  lastResult: Record<string, unknown> | null;
  lastError: string | null;
}

export interface CronJobSummary extends CronJobDefinition {
  timezone: string;
  active: boolean;
  running: boolean;
  lastStatus: CronRunStatus;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastDurationMs: number | null;
  runCount: number;
  lastResult: Record<string, unknown> | null;
  lastError: string | null;
}

const CRON_JOB_DEFINITIONS: readonly CronJobDefinition[] = [
  {
    name: 'task-deadlines',
    label: 'Quét công việc sắp hạn & quá hạn',
    description:
      'Tự động đánh dấu công việc quá hạn, chuyển sang cột OVERDUE và gửi cảnh báo qua thông báo & email.',
    cronExpression: CronExpression.EVERY_HOUR,
    scheduleLabel: 'Mỗi giờ (0 * * * *)',
  },
  {
    name: 'semester-status-sync',
    label: 'Đồng bộ trạng thái học kỳ',
    description:
      'Tự động chuyển trạng thái học kỳ (Upcoming -> Ongoing -> Completed) theo ngày bắt đầu và kết thúc.',
    cronExpression: '5 0 * * *',
    scheduleLabel: 'Hàng ngày lúc 00:05',
  },
  {
    name: 'exam-schedule-reminder',
    label: 'Nhắc lịch coi thi ngày mai',
    description:
      'Gửi thông báo và email tổng hợp các ca thi ngày mai cho giảng viên và giám thị có tên trong lịch thi.',
    cronExpression: '0 7 * * *',
    scheduleLabel: 'Hàng ngày lúc 07:00',
  },
  {
    name: 'weekly-digest',
    label: 'Gửi bản tin tổng kết tuần',
    description:
      'Tổng hợp công việc quá hạn, sắp hạn 7 ngày, đang thực hiện và đã xong trong tuần gửi qua email mỗi sáng thứ Hai.',
    cronExpression: '0 8 * * 1',
    scheduleLabel: 'Thứ Hai hàng tuần lúc 08:00',
  },
  {
    name: 'notification-cleanup',
    label: 'Dọn dẹp thông báo cũ',
    description:
      'Xóa vĩnh viễn thông báo đã xóa mềm quá 30 ngày và thông báo đã đọc quá 90 ngày để tối ưu cơ sở dữ liệu.',
    cronExpression: '0 2 * * 0',
    scheduleLabel: 'Chủ Nhật hàng tuần lúc 02:00',
  },
];

@Injectable()
export class CronJobsService implements OnModuleInit {
  private readonly logger = new Logger(CronJobsService.name);
  private readonly runningJobs = new Set<CronJobName>();
  private readonly runtimeStates = new Map<CronJobName, CronRuntimeState>();
  private readonly enabled: boolean;
  private readonly timezone: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly overdueCronService: OverdueCronService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly configService?: ConfigService,
    @Optional() private readonly cacheService?: CacheService,
  ) {
    const enabledRaw =
      this.configService?.get<string>('CRON_ENABLED') ??
      process.env.CRON_ENABLED ??
      'true';
    this.enabled = enabledRaw.toLowerCase() !== 'false';
    this.timezone =
      this.configService?.get<string>('CRON_TIMEZONE') ||
      process.env.CRON_TIMEZONE ||
      CRON_TIMEZONE;

    for (const def of CRON_JOB_DEFINITIONS) {
      this.runtimeStates.set(def.name, {
        lastStatus: 'idle',
        lastRunAt: null,
        lastDurationMs: null,
        runCount: 0,
        lastResult: null,
        lastError: null,
      });
    }
  }

  async onModuleInit() {
    if (this.enabled) return;

    this.logger.warn('CRON_ENABLED=false; stopping all scheduled cron jobs');
    for (const def of CRON_JOB_DEFINITIONS) {
      try {
        const job = this.schedulerRegistry.getCronJob(def.name);
        await job.stop();
      } catch {
        // Job may not be registered in isolated test environments.
      }
    }
  }

  @Cron(CronExpression.EVERY_HOUR, {
    name: 'task-deadlines',
    timeZone: CRON_TIMEZONE,
  })
  async handleTaskDeadlines() {
    return this.executeJob('task-deadlines', 'schedule');
  }

  @Cron('5 0 * * *', {
    name: 'semester-status-sync',
    timeZone: CRON_TIMEZONE,
  })
  async handleSemesterSync() {
    return this.executeJob('semester-status-sync', 'schedule');
  }

  @Cron('0 7 * * *', {
    name: 'exam-schedule-reminder',
    timeZone: CRON_TIMEZONE,
  })
  async handleExamReminder() {
    return this.executeJob('exam-schedule-reminder', 'schedule');
  }

  @Cron('0 8 * * 1', {
    name: 'weekly-digest',
    timeZone: CRON_TIMEZONE,
  })
  async handleWeeklyDigest() {
    return this.executeJob('weekly-digest', 'schedule');
  }

  @Cron('0 2 * * 0', {
    name: 'notification-cleanup',
    timeZone: CRON_TIMEZONE,
  })
  async handleNotificationCleanup() {
    return this.executeJob('notification-cleanup', 'schedule');
  }

  listJobs() {
    return {
      enabled: this.enabled,
      timezone: this.timezone,
      jobs: CRON_JOB_DEFINITIONS.map((def) => this.buildJobSummary(def)),
    };
  }

  async runJobNow(name: string, force = false) {
    const def = this.assertJobDefinition(name);
    const result = await this.executeJob(def.name, 'manual', force);
    return {
      job: this.buildJobSummary(def),
      result,
    };
  }

  async toggleJob(name: string): Promise<CronJobSummary> {
    const def = this.assertJobDefinition(name);
    let cronJob;
    try {
      cronJob = this.schedulerRegistry.getCronJob(def.name);
    } catch {
      throw new NotFoundException(`Không tìm thấy cron job "${name}"`);
    }

    if (cronJob.isActive) {
      await cronJob.stop();
      this.logger.log(`Paused cron job "${def.name}"`);
    } else {
      cronJob.start();
      this.logger.log(`Resumed cron job "${def.name}"`);
    }

    return this.buildJobSummary(def);
  }

  /** Executes a named job with overlap protection and runtime status tracking. */
  async executeJob(
    name: CronJobName,
    trigger: 'schedule' | 'manual',
    force = false,
  ): Promise<Record<string, unknown> | null> {
    const def = this.assertJobDefinition(name);

    if (this.runningJobs.has(def.name)) {
      if (trigger === 'manual') {
        throw new ConflictException('Cron job đang chạy, vui lòng thử lại sau');
      }
      this.logger.warn(`Skipping scheduled "${def.name}" because it is already running`);
      return null;
    }

    const state = this.runtimeStates.get(def.name)!;
    const startedAt = Date.now();
    this.runningJobs.add(def.name);
    state.lastStatus = 'running';
    state.lastError = null;

    try {
      const result = await this.dispatchJob(def.name, force);
      state.lastStatus = 'success';
      state.lastRunAt = new Date().toISOString();
      state.lastDurationMs = Date.now() - startedAt;
      state.runCount += 1;
      state.lastResult = result;
      state.lastError = null;

      this.logger.log(
        `Cron "${def.name}" (${trigger}) completed in ${state.lastDurationMs}ms: ${JSON.stringify(result)}`,
      );
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      state.lastStatus = 'error';
      state.lastRunAt = new Date().toISOString();
      state.lastDurationMs = Date.now() - startedAt;
      state.runCount += 1;
      state.lastError = message;

      this.logger.error(`Cron "${def.name}" (${trigger}) failed: ${message}`);
      if (trigger === 'manual') {
        throw error;
      }
      return null;
    } finally {
      this.runningJobs.delete(def.name);
    }
  }

  /** Transitions semester statuses between Upcoming, Ongoing, and Completed based on date range. */
  async syncSemesterStatuses(now = new Date()) {
    const semesters = await this.prisma.semester.findMany({
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        status: true,
      },
    });

    const transitions: Array<{
      id: string;
      name: string;
      from: SemesterStatus;
      to: SemesterStatus;
    }> = [];

    for (const semester of semesters) {
      const nextStatus =
        now < semester.startDate
          ? SemesterStatus.Upcoming
          : now <= semester.endDate
            ? SemesterStatus.Ongoing
            : SemesterStatus.Completed;

      if (semester.status !== nextStatus) {
        await this.prisma.semester.update({
          where: { id: semester.id },
          data: { status: nextStatus },
        });
        transitions.push({
          id: semester.id,
          name: semester.name,
          from: semester.status,
          to: nextStatus,
        });
      }
    }

    if (transitions.length > 0) {
      await this.cacheService?.delByPrefix('semesters:');
    }

    return {
      checkedCount: semesters.length,
      updatedCount: transitions.length,
      transitions,
    };
  }

  /** Sends one consolidated notification and email per user for tomorrow's scheduled exams. */
  async remindTomorrowExams(
    now = new Date(),
    options?: { force?: boolean },
  ) {
    const tomorrowMoment = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const targetDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: CRON_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(tomorrowMoment);

    const startOfTomorrowUtc = new Date(`${targetDate}T00:00:00.000Z`);
    const startOfDayAfterUtc = new Date(
      startOfTomorrowUtc.getTime() + 24 * 60 * 60 * 1000,
    );

    const exams = await this.prisma.examSchedule.findMany({
      where: {
        examDate: { gte: startOfTomorrowUtc, lt: startOfDayAfterUtc },
      },
      orderBy: [{ examSession: 'asc' }, { room: 'asc' }],
    });

    if (exams.length === 0) {
      return {
        targetDate,
        examsCount: 0,
        matchedUsersCount: 0,
        notifiedCount: 0,
        emailSentCount: 0,
      };
    }

    const activeUsers = await this.prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, username: true, email: true },
    });

    const userLookup = new Map<string, string>();
    for (const user of activeUsers) {
      const keys = [
        user.username,
        user.email,
        user.email.split('@')[0],
        user.name,
      ];
      for (const rawKey of keys) {
        const key = rawKey?.trim().toLowerCase();
        if (key && !userLookup.has(key)) {
          userLookup.set(key, user.id);
        }
      }
    }

    const examsByUser = new Map<string, typeof exams>();
    for (const exam of exams) {
      const candidates = [exam.lecturer, exam.examiner1, exam.examiner2];
      const matchedIds = new Set<string>();
      for (const raw of candidates) {
        const key = raw?.trim().toLowerCase();
        if (!key) continue;
        const userId = userLookup.get(key);
        if (userId) matchedIds.add(userId);
      }

      for (const userId of matchedIds) {
        const list = examsByUser.get(userId) ?? [];
        list.push(exam);
        examsByUser.set(userId, list);
      }
    }

    const alreadySentUsers = new Set<string>();
    if (!options?.force && examsByUser.size > 0) {
      const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const recentNotifs = await this.prisma.notification.findMany({
        where: {
          type: 'exam_reminder',
          deletedAt: null,
          createdAt: { gte: since24h },
        },
        select: { userId: true, data: true },
      });

      for (const item of recentNotifs) {
        const payload = item.data as { targetDate?: string } | null;
        if (payload?.targetDate === targetDate) {
          alreadySentUsers.add(item.userId);
        }
      }
    }

    let notifiedCount = 0;
    let emailSentCount = 0;

    for (const [userId, userExams] of examsByUser) {
      if (alreadySentUsers.has(userId)) continue;

      const summaryLines = userExams.map(
        (exam) =>
          `- Ca ${exam.examSession}: ${exam.subjectCode || 'Môn thi'} | Phòng ${exam.room || 'Chưa rõ'} | Lớp ${exam.className || 'N/A'}`,
      );

      const res = await this.notificationsService.notifyUser({
        userId,
        title: `Lịch thi ngày ${targetDate} (${userExams.length} ca)`,
        message: `Bạn có ${userExams.length} ca thi/coi thi vào ngày ${targetDate}:\n${summaryLines.join('\n')}`,
        type: 'exam_reminder',
        preferenceType: NotificationPreferenceType.task_due,
        data: {
          targetDate,
          examIds: userExams.map((exam) => exam.id),
        },
        sendEmail: true,
        actionPath: '/dashboard/exam-schedules',
        actionLabel: 'Xem lịch thi',
        badge: 'Lịch thi',
      });

      if (!res.skipped) notifiedCount += 1;
      if (res.emailSent) emailSentCount += 1;
    }

    return {
      targetDate,
      examsCount: exams.length,
      matchedUsersCount: examsByUser.size,
      notifiedCount,
      emailSentCount,
    };
  }

  /** Sends weekly task progress digests to opted-in active users with relevant tasks. */
  async sendWeeklyDigest(now = new Date(), options?: { force?: boolean }) {
    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        notificationPreferences: {
          where: { type: NotificationPreferenceType.weekly_newsletter },
          select: { enabled: true },
        },
      },
    });

    const optedInUsers = users.filter(
      (user) => user.notificationPreferences[0]?.enabled !== false,
    );

    const alreadySentUsers = new Set<string>();
    if (!options?.force && optedInUsers.length > 0) {
      const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const recentDigests = await this.prisma.notification.findMany({
        where: {
          type: 'weekly_digest',
          deletedAt: null,
          createdAt: { gte: since24h },
        },
        select: { userId: true },
      });
      for (const item of recentDigests) {
        alreadySentUsers.add(item.userId);
      }
    }

    const eligibleUsers = optedInUsers.filter(
      (user) => !alreadySentUsers.has(user.id),
    );
    if (eligibleUsers.length === 0) {
      return {
        eligibleUsersCount: 0,
        notifiedCount: 0,
        emailSentCount: 0,
        skippedEmptyCount: 0,
      };
    }

    const eligibleUserIds = eligibleUsers.map((user) => user.id);
    const assignments = await this.prisma.activityAssignee.findMany({
      where: { userId: { in: eligibleUserIds } },
      select: {
        userId: true,
        activity: {
          select: {
            id: true,
            status: true,
            endTime: true,
            updatedAt: true,
          },
        },
      },
    });

    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const metricsByUser = new Map<
      string,
      {
        overdueCount: number;
        dueNext7DaysCount: number;
        inProgressCount: number;
        completedLast7DaysCount: number;
      }
    >();

    for (const row of assignments) {
      const task = row.activity;
      if (!task) continue;
      const metrics = metricsByUser.get(row.userId) ?? {
        overdueCount: 0,
        dueNext7DaysCount: 0,
        inProgressCount: 0,
        completedLast7DaysCount: 0,
      };

      const isCompleted = task.status === ActivityStatus.completed;
      const isOverdue =
        task.status === ActivityStatus.overdue ||
        (!isCompleted && Boolean(task.endTime && task.endTime < now));

      if (isOverdue) metrics.overdueCount += 1;
      if (
        !isCompleted &&
        task.endTime &&
        task.endTime >= now &&
        task.endTime <= in7Days
      ) {
        metrics.dueNext7DaysCount += 1;
      }
      if (task.status === ActivityStatus.in_progress) {
        metrics.inProgressCount += 1;
      }
      if (isCompleted && task.updatedAt >= sevenDaysAgo) {
        metrics.completedLast7DaysCount += 1;
      }

      metricsByUser.set(row.userId, metrics);
    }

    let notifiedCount = 0;
    let emailSentCount = 0;
    let skippedEmptyCount = 0;

    for (const user of eligibleUsers) {
      const metrics = metricsByUser.get(user.id);
      if (
        !metrics ||
        (metrics.overdueCount === 0 &&
          metrics.dueNext7DaysCount === 0 &&
          metrics.inProgressCount === 0 &&
          metrics.completedLast7DaysCount === 0)
      ) {
        skippedEmptyCount += 1;
        continue;
      }

      const message = [
        `Xin chào ${user.name || 'bạn'}, dưới đây là tổng kết công việc tuần của bạn:`,
        `- Quá hạn: ${metrics.overdueCount}`,
        `- Sắp đến hạn (7 ngày tới): ${metrics.dueNext7DaysCount}`,
        `- Đang thực hiện: ${metrics.inProgressCount}`,
        `- Hoàn thành 7 ngày qua: ${metrics.completedLast7DaysCount}`,
      ].join('\n');

      const res = await this.notificationsService.notifyUser({
        userId: user.id,
        title: 'Bản tin công việc tuần này',
        message,
        type: 'weekly_digest',
        preferenceType: NotificationPreferenceType.weekly_newsletter,
        data: metrics,
        sendEmail: true,
        actionPath: '/dashboard/my-tasks',
        actionLabel: 'Mở Việc của tôi',
        badge: 'Tổng kết tuần',
      });

      if (!res.skipped) notifiedCount += 1;
      if (res.emailSent) emailSentCount += 1;
    }

    return {
      eligibleUsersCount: eligibleUsers.length,
      notifiedCount,
      emailSentCount,
      skippedEmptyCount,
    };
  }

  /** Hard-deletes soft-deleted notifications (>30d) and old read notifications (>90d). */
  async cleanupOldNotifications(now = new Date()) {
    const softDeletedCutoff = new Date(
      now.getTime() - 30 * 24 * 60 * 60 * 1000,
    );
    const readCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

    const [softRes, readRes] = await Promise.all([
      this.prisma.notification.deleteMany({
        where: { deletedAt: { lt: softDeletedCutoff } },
      }),
      this.prisma.notification.deleteMany({
        where: {
          isRead: true,
          deletedAt: null,
          createdAt: { lt: readCutoff },
        },
      }),
    ]);

    return {
      deletedSoftRemovedCount: softRes.count,
      deletedOldReadCount: readRes.count,
      totalDeleted: softRes.count + readRes.count,
    };
  }

  private async dispatchJob(
    name: CronJobName,
    force: boolean,
  ): Promise<Record<string, unknown>> {
    switch (name) {
      case 'task-deadlines':
        return {
          ...(await this.overdueCronService.checkUpcomingAndOverdueTasks(
            new Date(),
            { force },
          )),
        };
      case 'semester-status-sync':
        return await this.syncSemesterStatuses();
      case 'exam-schedule-reminder':
        return await this.remindTomorrowExams(new Date(), { force });
      case 'weekly-digest':
        return await this.sendWeeklyDigest(new Date(), { force });
      case 'notification-cleanup':
        return await this.cleanupOldNotifications();
    }
  }

  private assertJobDefinition(name: string): CronJobDefinition {
    const def = CRON_JOB_DEFINITIONS.find((item) => item.name === name);
    if (!def) {
      throw new NotFoundException(`Không tìm thấy cron job "${name}"`);
    }
    return def;
  }

  private buildJobSummary(def: CronJobDefinition): CronJobSummary {
    const state = this.runtimeStates.get(def.name)!;
    let active = false;
    let nextRunAt: string | null = null;

    try {
      const cronJob = this.schedulerRegistry.getCronJob(def.name);
      active = Boolean(cronJob.isActive);
      if (active) {
        nextRunAt = cronJob.nextDate().toISO();
      }
    } catch {
      active = false;
      nextRunAt = null;
    }

    return {
      ...def,
      timezone: this.timezone,
      active,
      running: this.runningJobs.has(def.name),
      lastStatus: state.lastStatus,
      lastRunAt: state.lastRunAt,
      nextRunAt,
      lastDurationMs: state.lastDurationMs,
      runCount: state.runCount,
      lastResult: state.lastResult,
      lastError: state.lastError,
    };
  }
}
