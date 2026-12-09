import { NotificationPreferenceType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const createDeps = () => {
    const prisma = {
      notificationPreference: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn().mockResolvedValue({}),
      },
      notification: {
        create: vi.fn().mockResolvedValue({ id: 'notif-1', title: 'Test' }),
        updateMany: vi.fn().mockResolvedValue({ count: 3 }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({
          email: 'user@example.com',
          isActive: true,
        }),
      },
    };
    const mailService = {
      sendNotificationEmail: vi
        .fn()
        .mockResolvedValue({ sent: true, id: 'email-1' }),
    };

    return {
      prisma,
      mailService,
      service: new NotificationsService(prisma as never, mailService as never),
    };
  };

  it('creates DB notification and sends Resend email when enabled', async () => {
    const { service, prisma, mailService } = createDeps();

    const res = await service.notifyUser({
      userId: 'u-1',
      title: 'Bạn được giao việc',
      message: 'Kiểm tra tài liệu',
      type: 'task_assigned',
      preferenceType: NotificationPreferenceType.task_assigned,
    });

    expect(res.skipped).toBe(false);
    expect(res.emailSent).toBe(true);
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'u-1',
          type: 'task_assigned',
        }),
      }),
    );
    expect(mailService.sendNotificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        title: 'Bạn được giao việc',
      }),
    );
  });

  it('merges actionPath and actionLabel into notification.data for CTA navigation', async () => {
    const { service, prisma } = createDeps();

    await service.notifyUser({
      userId: 'u-1',
      title: 'Nhắc tên',
      message: 'Ping',
      type: 'task_mention',
      data: { workspaceId: 'ws-1', activityId: 'act-1', commentId: 'cmt-1' },
      actionPath: '/dashboard?taskId=act-1&tab=comments&commentId=cmt-1',
      actionLabel: 'Xem bình luận',
      sendEmail: false,
    });

    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          data: {
            workspaceId: 'ws-1',
            activityId: 'act-1',
            commentId: 'cmt-1',
            actionPath: '/dashboard?taskId=act-1&tab=comments&commentId=cmt-1',
            actionLabel: 'Xem bình luận',
          },
        }),
      }),
    );
  });

  it('skips DB and email delivery when user preference is disabled', async () => {
    const { service, prisma, mailService } = createDeps();
    prisma.notificationPreference.findUnique.mockResolvedValueOnce({
      enabled: false,
    });

    const res = await service.notifyUser({
      userId: 'u-1',
      title: 'Bình luận mới',
      message: 'Nội dung',
      type: 'task_comment',
      preferenceType: NotificationPreferenceType.task_comment,
    });

    expect(res.skipped).toBe(true);
    expect(res.emailSent).toBe(false);
    expect(prisma.notification.create).not.toHaveBeenCalled();
    expect(mailService.sendNotificationEmail).not.toHaveBeenCalled();
  });

  it('sends reminders to unique recipients and clears inbox notifications', async () => {
    const { service, prisma } = createDeps();

    const reminderRes = await service.sendReminder(
      {
        userIds: ['u-1', 'u-1', 'u-2'],
        title: 'Nhắc nhở',
        message: 'Hoàn thành trước 17h',
        sendEmail: true,
      },
      'sender-1',
    );
    expect(reminderRes).toEqual({ total: 2, sentCount: 2, emailSentCount: 2 });

    const cleared = await service.clearAll('u-1');
    expect(cleared).toEqual({ count: 3 });
    expect(prisma.notification.updateMany).toHaveBeenCalled();
  });
});
