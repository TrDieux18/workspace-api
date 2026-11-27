import { Injectable, Logger } from '@nestjs/common';
import {
  ActivityStatus,
  NotificationPreferenceType,
  StageGroupStatus,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { NotificationsService } from '@/api/notifications/notifications.service';

export interface OverdueCheckResult {
  checkedCount: number;
  markedOverdueCount: number;
  movedStageCount: number;
  notifiedCount: number;
  emailSentCount: number;
}

@Injectable()
export class OverdueCronService {
  private readonly logger = new Logger(OverdueCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** Marks overdue tasks, moves them to OVERDUE stage, logs changes, and notifies assignees via DB + Resend email. */
  async checkUpcomingAndOverdueTasks(
    now = new Date(),
    options?: { force?: boolean },
  ): Promise<OverdueCheckResult> {
    const horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const tasks = await this.prisma.activity.findMany({
      where: {
        endTime: { not: null, lte: horizon },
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
      },
      include: {
        stage: { select: { id: true, title: true } },
        assignees: { select: { userId: true } },
        workspace: { select: { name: true } },
      },
    });

    if (tasks.length === 0) {
      return {
        checkedCount: 0,
        markedOverdueCount: 0,
        movedStageCount: 0,
        notifiedCount: 0,
        emailSentCount: 0,
      };
    }

    const workspaceIds = Array.from(new Set(tasks.map((t) => t.workspaceId)));
    const overdueStages = await this.prisma.stage.findMany({
      where: {
        workspaceId: { in: workspaceIds },
        OR: [{ isOverdue: true }, { title: 'OVERDUE' }],
      },
      orderBy: { isOverdue: 'desc' },
      select: { id: true, workspaceId: true, title: true },
    });

    const overdueStageByWorkspace = new Map<
      string,
      { id: string; workspaceId: string; title: string }
    >();
    for (const stage of overdueStages) {
      if (!overdueStageByWorkspace.has(stage.workspaceId)) {
        overdueStageByWorkspace.set(stage.workspaceId, stage);
      }
    }

    const sentKeys = new Set<string>();
    if (!options?.force) {
      const recentNotifs = await this.prisma.notification.findMany({
        where: {
          type: { in: ['task_overdue', 'task_due_soon'] },
          deletedAt: null,
          createdAt: { gte: since24h },
        },
        select: { userId: true, type: true, data: true },
      });

      for (const item of recentNotifs) {
        const payload = item.data as { activityId?: string } | null;
        if (payload?.activityId) {
          sentKeys.add(`${item.userId}:${item.type}:${payload.activityId}`);
        }
      }
    }

    let markedOverdueCount = 0;
    let movedStageCount = 0;
    let notifiedCount = 0;
    let emailSentCount = 0;

    for (const task of tasks) {
      if (!task.endTime) continue;
      const isOverdue = task.endTime.getTime() < now.getTime();

      if (isOverdue) {
        const overdueStage = overdueStageByWorkspace.get(task.workspaceId);
        const shouldUpdateStatus = task.status !== ActivityStatus.overdue;
        const shouldMoveStage = Boolean(
          overdueStage && task.stageId !== overdueStage.id,
        );

        if (shouldUpdateStatus || shouldMoveStage) {
          await this.prisma.activity.update({
            where: { id: task.id },
            data: {
              status: ActivityStatus.overdue,
              ...(shouldMoveStage && overdueStage
                ? { stageId: overdueStage.id }
                : {}),
            },
          });
          markedOverdueCount += 1;

          if (shouldMoveStage && overdueStage) {
            movedStageCount += 1;
            try {
              await this.prisma.activityLog.create({
                data: {
                  activityId: task.id,
                  userId: null,
                  action: 'UPDATED',
                  message: `Tự động chuyển sang "${overdueStage.title}" do quá hạn lúc ${now.toLocaleString('vi-VN')}`,
                  oldValue: {
                    stageId: task.stageId,
                    stageTitle: task.stage?.title ?? null,
                    status: task.status,
                  },
                  newValue: {
                    stageId: overdueStage.id,
                    stageTitle: overdueStage.title,
                    status: ActivityStatus.overdue,
                  },
                  metadata: {
                    type: 'AUTO_OVERDUE',
                    automated: true,
                  },
                },
              });
            } catch (logError) {
              this.logger.warn(
                `Could not create AUTO_OVERDUE log for activity ${task.id}: ${
                  logError instanceof Error ? logError.message : 'Unknown error'
                }`,
              );
            }
          }
        }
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
      movedStageCount,
      notifiedCount,
      emailSentCount,
    };
  }
}
