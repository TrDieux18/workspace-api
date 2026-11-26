import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ActivityStatus, NotificationPreferenceType } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { NotificationsService } from '@/api/notifications/notifications.service';

@Injectable()
export class OverdueCronService {
  private readonly logger = new Logger(OverdueCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleDeadlineSweep() {
    const result = await this.checkUpcomingAndOverdueTasks();
    if (result.markedOverdueCount > 0 || result.notifiedCount > 0) {
      this.logger.log(
        `Deadline sweep: checked=${result.checkedCount}, overdue=${result.markedOverdueCount}, notified=${result.notifiedCount}, emails=${result.emailSentCount}`,
      );
    }
  }

  /** Marks overdue tasks, deduplicates 24h reminders, and notifies assignees via DB + Resend email. */
  async checkUpcomingAndOverdueTasks(now = new Date()) {
    const horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const tasks = await this.prisma.activity.findMany({
      where: {
        endTime: { not: null, lte: horizon },
        status: { not: ActivityStatus.completed },
      },
      include: {
        assignees: { select: { userId: true } },
        workspace: { select: { name: true } },
      },
    });

    if (tasks.length === 0) {
      return {
        checkedCount: 0,
        markedOverdueCount: 0,
        notifiedCount: 0,
        emailSentCount: 0,
      };
    }

    const recentNotifs = await this.prisma.notification.findMany({
      where: {
        type: { in: ['task_overdue', 'task_due_soon'] },
        deletedAt: null,
        createdAt: { gte: since24h },
      },
      select: { userId: true, type: true, data: true },
    });

    const sentKeys = new Set<string>();
    for (const item of recentNotifs) {
      const payload = item.data as { activityId?: string } | null;
      if (payload?.activityId) {
        sentKeys.add(`${item.userId}:${item.type}:${payload.activityId}`);
      }
    }

    let markedOverdueCount = 0;
    let notifiedCount = 0;
    let emailSentCount = 0;

    for (const task of tasks) {
      if (!task.endTime) continue;
      const isOverdue = task.endTime.getTime() < now.getTime();

      if (isOverdue && task.status !== ActivityStatus.overdue) {
        await this.prisma.activity.update({
          where: { id: task.id },
          data: { status: ActivityStatus.overdue },
        });
        markedOverdueCount += 1;
      }

      const type = isOverdue ? 'task_overdue' : 'task_due_soon';
      const formattedDeadline = task.endTime.toLocaleString('vi-VN');
      const title = isOverdue
        ? `Công việc quá hạn: ${task.name}`
        : `Công việc sắp đến hạn: ${task.name}`;
      const message = isOverdue
        ? `Công việc "${task.name}" trong workspace "${task.workspace?.name || ''}" đã quá hạn lúc ${formattedDeadline}.`
        : `Công việc "${task.name}" trong workspace "${task.workspace?.name || ''}" sẽ đến hạn lúc ${formattedDeadline}.`;

      for (const assignee of task.assignees) {
        const key = `${assignee.userId}:${type}:${task.id}`;
        if (sentKeys.has(key)) continue;

        const res = await this.notificationsService.notifyUser({
          userId: assignee.userId,
          title,
          message,
          type,
          preferenceType: NotificationPreferenceType.task_due,
          data: { activityId: task.id, workspaceId: task.workspaceId },
          sendEmail: true,
          actionPath: '/dashboard/my-tasks',
          actionLabel: 'Xem công việc',
          badge: isOverdue ? 'Quá hạn' : 'Sắp đến hạn',
        });

        sentKeys.add(key);
        if (!res.skipped) notifiedCount += 1;
        if (res.emailSent) emailSentCount += 1;
      }
    }

    return {
      checkedCount: tasks.length,
      markedOverdueCount,
      notifiedCount,
      emailSentCount,
    };
  }
}
