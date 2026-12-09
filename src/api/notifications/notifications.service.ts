import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { NotificationPreferenceType, type Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { MailService } from '@/mail/mail.service';
import {
  CreateReminderDto,
  UpdateNotificationPreferencesDto,
} from './dto/notification.dto';
import { RealtimeEventsService } from './realtime-events.service';

const ALL_PREFERENCE_TYPES: NotificationPreferenceType[] = [
  NotificationPreferenceType.task_assigned,
  NotificationPreferenceType.task_comment,
  NotificationPreferenceType.task_due,
  NotificationPreferenceType.workspace_member,
  NotificationPreferenceType.weekly_newsletter,
  NotificationPreferenceType.security,
];

export interface NotifyUserParams {
  userId: string;
  senderId?: string;
  title: string;
  message: string;
  type: string;
  preferenceType?: NotificationPreferenceType;
  data?: Record<string, any>;
  sendEmail?: boolean;
  actionPath?: string;
  actionLabel?: string;
  badge?: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
  ) {}

  async findAll(userId: string, isRead?: boolean) {
    const where: Record<string, any> = { userId, deletedAt: null };
    if (isRead !== undefined) {
      where.isRead = isRead;
    }

    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.notification.count({
        where: { userId, isRead: false, deletedAt: null },
      }),
    ]);

    return { items, unreadCount };
  }

  async markAsRead(id: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id },
    });
    if (!notification || notification.userId !== userId) {
      throw new NotFoundException('Không tìm thấy thông báo');
    }

    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllAsRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false, deletedAt: null },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async clearAll(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  async remove(id: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id },
    });
    if (!notification || notification.userId !== userId) {
      throw new NotFoundException('Không tìm thấy thông báo');
    }

    return this.prisma.notification.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  async getPreferences(userId: string) {
    const saved = await this.prisma.notificationPreference.findMany({
      where: { userId },
    });
    const map = new Map(saved.map((item) => [item.type, item.enabled]));

    return ALL_PREFERENCE_TYPES.map((type) => ({
      type,
      enabled: map.has(type) ? Boolean(map.get(type)) : true,
    }));
  }

  async updatePreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    for (const item of dto.preferences) {
      await this.prisma.notificationPreference.upsert({
        where: { userId_type: { userId, type: item.type } },
        create: { userId, type: item.type, enabled: item.enabled },
        update: { enabled: item.enabled },
      });
    }

    return this.getPreferences(userId);
  }

  /** Creates an in-app notification and delivers an email via Resend when allowed by user preferences. */
  async notifyUser(params: NotifyUserParams) {
    if (params.preferenceType) {
      const pref = await this.prisma.notificationPreference.findUnique({
        where: {
          userId_type: { userId: params.userId, type: params.preferenceType },
        },
      });
      if (pref && !pref.enabled) {
        return { skipped: true, emailSent: false };
      }
    }

    const mergedData: Record<string, any> = {
      ...params.data,
      ...(params.actionPath ? { actionPath: params.actionPath } : {}),
      ...(params.actionLabel ? { actionLabel: params.actionLabel } : {}),
    };

    const notification = await this.prisma.notification.create({
      data: {
        userId: params.userId,
        senderId: params.senderId,
        title: params.title,
        message: params.message,
        type: params.type,
        data:
          Object.keys(mergedData).length > 0
            ? (mergedData as Prisma.InputJsonValue)
            : undefined,
      },
    });

    this.realtimeEvents?.emitNotification(params.userId, notification);

    let emailSent = false;
    let emailReason: string | undefined;

    if (params.sendEmail !== false) {
      const recipient = await this.prisma.user.findUnique({
        where: { id: params.userId },
        select: { email: true, isActive: true },
      });
      if (recipient?.isActive && recipient.email) {
        const result = await this.mailService.sendNotificationEmail({
          to: recipient.email,
          title: params.title,
          message: params.message,
          badge: params.badge,
          actionPath: params.actionPath,
          actionLabel: params.actionLabel,
        });
        emailSent = result.sent;
        emailReason = result.reason;
      }
    }

    return {
      skipped: false,
      notification,
      emailSent,
      emailReason,
    };
  }

  async sendReminder(dto: CreateReminderDto, senderId: string) {
    const uniqueUserIds = Array.from(new Set(dto.userIds));
    let sentCount = 0;
    let emailSentCount = 0;

    let activityWorkspaceId: string | undefined;
    if (dto.activityId) {
      const activity = await this.prisma.activity.findUnique({
        where: { id: dto.activityId },
        select: { workspaceId: true },
      });
      activityWorkspaceId = activity?.workspaceId;
    }

    const actionPath = dto.activityId
      ? `/dashboard?taskId=${dto.activityId}&tab=details`
      : '/dashboard/my-tasks';

    for (const userId of uniqueUserIds) {
      const res = await this.notifyUser({
        userId,
        senderId,
        title: dto.title.trim(),
        message: dto.message.trim(),
        type: 'reminder',
        preferenceType: NotificationPreferenceType.task_due,
        data: dto.activityId
          ? {
              activityId: dto.activityId,
              ...(activityWorkspaceId
                ? { workspaceId: activityWorkspaceId }
                : {}),
              tab: 'details',
            }
          : undefined,
        sendEmail: dto.sendEmail ?? true,
        actionPath,
        actionLabel: 'Xem công việc',
        badge: 'Nhắc nhở',
      });

      if (!res.skipped) {
        sentCount += 1;
      }
      if (res.emailSent) {
        emailSentCount += 1;
      }
    }

    return {
      total: uniqueUserIds.length,
      sentCount,
      emailSentCount,
    };
  }
}
