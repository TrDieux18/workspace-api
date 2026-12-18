import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole, WorkspaceRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { ChatService } from './chat.service';

describe('ChatService', () => {
  const createDeps = () => {
    const prisma = {
      workspaceMessage: {
        findMany: vi.fn(),
        create: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        count: vi.fn().mockResolvedValue(0),
      },
      activity: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      workspaceMember: {
        findUnique: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([
          {
            user: {
              id: 'u-2',
              username: 'minh.nguyen',
              email: 'minh.nguyen@ptit.edu.vn',
            },
          },
        ]),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ role: UserRole.GV }),
      },
    };
    const workspaceAccess = {
      verifyAccess: vi.fn().mockResolvedValue({
        id: 'ws-1',
        name: 'KTPM',
        ownerId: 'u-owner',
        members: [{ role: WorkspaceRole.member }],
      }),
    };
    const notificationsService = {
      notifyUser: vi.fn().mockResolvedValue({ skipped: false }),
    };
    const realtimeEvents = {
      emitWorkspaceChat: vi.fn(),
    };

    return {
      prisma,
      workspaceAccess,
      notificationsService,
      realtimeEvents,
      service: new ChatService(
        prisma as never,
        workspaceAccess as never,
        notificationsService as never,
        realtimeEvents as never,
      ),
    };
  };

  it('sends workspace chat message, broadcasts WS event, and notifies @mentions without email spam', async () => {
    const { service, prisma, realtimeEvents, notificationsService } = createDeps();
    prisma.workspaceMessage.create.mockResolvedValue({
      id: 'msg-1',
      workspaceId: 'ws-1',
      userId: 'u-1',
      content: 'Chào @minh.nguyen xem giúp nhé',
      createdAt: new Date(),
      user: { id: 'u-1', name: 'An', username: 'an', email: 'an@ptit.edu.vn', avatar: null },
    });

    const msg = await service.sendMessage('ws-1', 'u-1', {
      content: '  Chào @minh.nguyen xem giúp nhé  ',
    });

    expect(msg.id).toBe('msg-1');
    expect(realtimeEvents.emitWorkspaceChat).toHaveBeenCalledWith(
      'ws-1',
      expect.objectContaining({
        action: 'created',
        messageId: 'msg-1',
      }),
    );

    // Flush fire-and-forget mention promise
    await Promise.resolve();
    await Promise.resolve();

    expect(notificationsService.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-2',
        type: 'chat_mention',
        sendEmail: false,
        data: { workspaceId: 'ws-1', messageId: 'msg-1' },
        actionPath: '/dashboard/chat?messageId=msg-1',
      }),
    );
  });

  it('lists messages chronologically and reports cursor pagination metadata', async () => {
    const { service, prisma } = createDeps();
    prisma.workspaceMessage.findMany.mockResolvedValue([
      { id: 'm-3', content: 'three' },
      { id: 'm-2', content: 'two' },
      { id: 'm-1', content: 'one' }, // extra item signaling hasMore
    ]);

    const res = await service.listMessages('ws-1', 'u-1', undefined, 2);

    expect(res.hasMore).toBe(true);
    expect(res.nextCursor).toBe('m-2');
    expect(res.items.map((m) => m.id)).toEqual(['m-2', 'm-3']);
  });

  it('blocks non-author non-admin from deleting another user message', async () => {
    const { service, prisma } = createDeps();
    prisma.workspaceMessage.findUnique.mockResolvedValue({
      id: 'msg-9',
      workspaceId: 'ws-1',
      userId: 'u-2',
      deletedAt: null,
    });

    await expect(service.deleteMessage('ws-1', 'msg-9', 'u-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('supports image-only and /task references in metadata while blocking unsafe URLs', async () => {
    const { service, prisma, realtimeEvents } = createDeps();
    prisma.activity.findMany.mockResolvedValue([
      {
        id: 'task-1',
        name: 'Chấm thi cuối kỳ',
        priority: 'high',
        status: 'in_progress',
        stage: { title: 'Đang làm', color: '#8b5cf6' },
      },
    ]);
    prisma.workspaceMessage.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'msg-img-1',
        ...data,
        createdAt: new Date(),
        user: { id: 'u-1', name: 'An', username: 'an', email: 'an@ptit.edu.vn', avatar: null },
      }),
    );

    const created = await service.sendMessage('ws-1', 'u-1', {
      content: '',
      attachments: [
        {
          url: 'https://res.cloudinary.com/demo/image/upload/v1/sample.png',
          name: 'sample.png',
          mimeType: 'image/png',
          size: 1024,
        },
        {
          url: 'javascript:alert(1)',
          name: 'evil.png',
        },
      ],
      taskIds: ['task-1', 'task-other-ws'],
    });

    expect(created.id).toBe('msg-img-1');
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['task-1', 'task-other-ws'] }, workspaceId: 'ws-1' },
      }),
    );
    expect(prisma.workspaceMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: '',
          metadata: {
            images: [
              {
                url: 'https://res.cloudinary.com/demo/image/upload/v1/sample.png',
                name: 'sample.png',
                mimeType: 'image/png',
                size: 1024,
              },
            ],
            taskRefs: [
              {
                id: 'task-1',
                name: 'Chấm thi cuối kỳ',
                priority: 'high',
                status: 'in_progress',
                stageTitle: 'Đang làm',
                stageColor: '#8b5cf6',
              },
            ],
          },
        }),
      }),
    );
    expect(realtimeEvents.emitWorkspaceChat).toHaveBeenCalled();
  });

  it('rejects empty message when neither text, image, nor task is attached', async () => {
    const { service } = createDeps();

    await expect(
      service.sendMessage('ws-1', 'u-1', {
        content: '   ',
        attachments: [{ url: 'javascript:alert(1)' }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('supports search filter, persistent unread count, markAsRead, and admin-only pinning', async () => {
    const { service, prisma, workspaceAccess, realtimeEvents } = createDeps();

    prisma.workspaceMessage.findMany.mockResolvedValue([]);
    await service.listMessages('ws-1', 'u-1', undefined, 25, '  lịch thi ');
    expect(prisma.workspaceMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: 'ws-1',
          deletedAt: null,
          content: { contains: 'lịch thi', mode: 'insensitive' },
        }),
      }),
    );

    const lastRead = new Date('2026-12-18T10:00:00Z');
    prisma.workspaceMember.findUnique.mockResolvedValueOnce({
      lastReadChatAt: lastRead,
    });
    prisma.workspaceMessage.count.mockResolvedValueOnce(4);

    await expect(service.getUnreadCount('ws-1', 'u-1')).resolves.toEqual({
      unreadCount: 4,
    });
    expect(prisma.workspaceMessage.count).toHaveBeenCalledWith({
      where: {
        workspaceId: 'ws-1',
        deletedAt: null,
        userId: { not: 'u-1' },
        createdAt: { gt: lastRead },
      },
    });

    const readRes = await service.markAsRead('ws-1', 'u-1');
    expect(readRes.ok).toBe(true);
    expect(prisma.workspaceMember.updateMany).toHaveBeenCalled();

    // Non-admin member cannot pin
    prisma.workspaceMessage.findUnique.mockResolvedValueOnce({
      id: 'msg-1',
      workspaceId: 'ws-1',
      isPinned: false,
      deletedAt: null,
    });
    await expect(service.togglePinMessage('ws-1', 'msg-1', 'u-1')).rejects.toThrow(
      ForbiddenException,
    );

    // Admin can pin & broadcast chat:pinned
    workspaceAccess.verifyAccess.mockResolvedValueOnce({
      id: 'ws-1',
      ownerId: 'u-owner',
      members: [{ role: WorkspaceRole.admin }],
    });
    prisma.workspaceMessage.findUnique.mockResolvedValueOnce({
      id: 'msg-1',
      workspaceId: 'ws-1',
      isPinned: false,
      deletedAt: null,
    });
    prisma.workspaceMessage.update.mockResolvedValueOnce({
      id: 'msg-1',
      workspaceId: 'ws-1',
      isPinned: true,
      content: 'Quan trọng',
    });

    const pinned = await service.togglePinMessage('ws-1', 'msg-1', 'u-admin');
    expect(pinned.isPinned).toBe(true);
    expect(realtimeEvents.emitWorkspaceChat).toHaveBeenCalledWith(
      'ws-1',
      expect.objectContaining({
        action: 'pinned',
        messageId: 'msg-1',
        isPinned: true,
      }),
    );
  });
});
