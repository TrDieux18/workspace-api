import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  NotificationPreferenceType,
  type Prisma,
  UserRole,
  WorkspaceRole,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { resolveMentionedUserIds } from '@/common/mention.util';
import { NotificationsService } from '@/api/notifications/notifications.service';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';
import type {
  ChatAttachmentDto,
  CreateWorkspaceMessageDto,
} from './dto/chat.dto';

export interface ChatImageAttachment {
  url: string;
  name?: string;
  mimeType?: string;
  size?: number;
}

export interface ChatTaskReference {
  id: string;
  name: string;
  priority: string | null;
  status: string;
  stageTitle: string | null;
  stageColor: string | null;
}

export interface WorkspaceChatMetadata {
  images?: ChatImageAttachment[];
  taskRefs?: ChatTaskReference[];
}

const MESSAGE_USER_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  avatar: true,
};

function isSafeAttachmentUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
  ) {}

  /** Lists workspace general chat history in chronological order with cursor pagination & search. */
  async listMessages(
    workspaceId: string,
    userId: string,
    cursor?: string,
    limit = 50,
    search?: string,
    pinnedOnly = false,
  ) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const safeLimit = Math.min(Math.max(limit || 50, 1), 100);
    const trimmedSearch = search?.trim();
    const where: Prisma.WorkspaceMessageWhereInput = {
      workspaceId,
      deletedAt: null,
      ...(pinnedOnly ? { isPinned: true } : {}),
      ...(trimmedSearch
        ? { content: { contains: trimmedSearch, mode: 'insensitive' } }
        : {}),
    };

    const rows = await this.prisma.workspaceMessage.findMany({
      where,
      include: { user: { select: MESSAGE_USER_SELECT } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: safeLimit + 1,
    });

    const hasMore = rows.length > safeLimit;
    const page = hasMore ? rows.slice(0, safeLimit) : rows;
    const items = page.slice().reverse();
    const nextCursor = hasMore && items.length > 0 ? items[0].id : null;

    return { items, nextCursor, hasMore };
  }

  /** Lists up to 10 most recent pinned messages in the workspace. */
  async listPinnedMessages(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    return this.prisma.workspaceMessage.findMany({
      where: { workspaceId, deletedAt: null, isPinned: true },
      include: { user: { select: MESSAGE_USER_SELECT } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  }

  /** Returns persistent unread chat message count for the user inside a workspace. */
  async getUnreadCount(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { lastReadChatAt: true },
    });

    const unreadCount = await this.prisma.workspaceMessage.count({
      where: {
        workspaceId,
        deletedAt: null,
        userId: { not: userId },
        ...(member?.lastReadChatAt
          ? { createdAt: { gt: member.lastReadChatAt } }
          : {}),
      },
    });

    return { unreadCount };
  }

  /** Marks all messages in the workspace chat as read up to now for this user. */
  async markAsRead(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);
    const readAt = new Date();
    await this.prisma.workspaceMember.updateMany({
      where: { workspaceId, userId },
      data: { lastReadChatAt: readAt },
    });
    return { ok: true, readAt: readAt.toISOString() };
  }

  /** Pins or unpins a workspace message (Owner, Admin, or SUPERADMIN only). */
  async togglePinMessage(
    workspaceId: string,
    messageId: string,
    userId: string,
    explicitState?: boolean,
  ) {
    const workspace = await this.workspaceAccess.verifyAccess(
      workspaceId,
      userId,
    );

    const isWorkspaceAdmin =
      workspace.ownerId === userId ||
      workspace.members.some(
        (m) => m.role === WorkspaceRole.owner || m.role === WorkspaceRole.admin,
      );
    if (!isWorkspaceAdmin) {
      const actor = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (actor?.role !== UserRole.SUPERADMIN) {
        throw new ForbiddenException(
          'Chỉ Owner hoặc Admin mới có quyền ghim tin nhắn',
        );
      }
    }

    const message = await this.prisma.workspaceMessage.findUnique({
      where: { id: messageId },
    });
    if (!message || message.deletedAt || message.workspaceId !== workspaceId) {
      throw new NotFoundException('Không tìm thấy tin nhắn');
    }

    const nextPinned =
      typeof explicitState === 'boolean' ? explicitState : !message.isPinned;

    const updated = await this.prisma.workspaceMessage.update({
      where: { id: messageId },
      data: { isPinned: nextPinned },
      include: { user: { select: MESSAGE_USER_SELECT } },
    });

    this.realtimeEvents?.emitWorkspaceChat(workspaceId, {
      action: 'pinned',
      workspaceId,
      messageId: updated.id,
      isPinned: updated.isPinned,
      message: updated,
    });

    return updated;
  }

  /** Persists a chat message (text, images, task refs), broadcasts it, and notifies @mentions. */
  async sendMessage(
    workspaceId: string,
    userId: string,
    dto: CreateWorkspaceMessageDto,
  ) {
    const workspace = await this.workspaceAccess.verifyAccess(
      workspaceId,
      userId,
    );

    const trimmed = dto.content?.trim() ?? '';
    if (trimmed.length > 2000) {
      throw new BadRequestException('Tin nhắn tối đa 2000 ký tự');
    }

    const images = this.sanitizeAttachments(dto.attachments);
    const taskRefs = await this.resolveTaskReferences(workspaceId, dto.taskIds);

    if (!trimmed && images.length === 0 && taskRefs.length === 0) {
      throw new BadRequestException('Nội dung tin nhắn không được để trống');
    }

    const metadata: WorkspaceChatMetadata = {};
    if (images.length > 0) {
      metadata.images = images;
    }
    if (taskRefs.length > 0) {
      metadata.taskRefs = taskRefs;
    }

    const created = await this.prisma.workspaceMessage.create({
      data: {
        workspaceId,
        userId,
        content: trimmed,
        ...(Object.keys(metadata).length > 0
          ? { metadata: metadata as Prisma.InputJsonValue }
          : {}),
      },
      include: {
        user: { select: MESSAGE_USER_SELECT },
      },
    });

    this.realtimeEvents?.emitWorkspaceChat(workspaceId, {
      action: 'created',
      workspaceId,
      messageId: created.id,
      message: created,
    });

    if (this.prisma.workspaceMember?.updateMany) {
      void this.prisma.workspaceMember
        .updateMany({
          where: { workspaceId, userId },
          data: { lastReadChatAt: created.createdAt ?? new Date() },
        })
        .catch(() => undefined);
    }

    if (this.notificationsService && trimmed) {
      void this.notifyChatMentions(
        workspaceId,
        workspace.name,
        created.id,
        created.user?.name || created.user?.email || 'Thành viên',
        trimmed,
        userId,
      ).catch(() => undefined);
    }

    return created;
  }

  private sanitizeAttachments(
    rawAttachments?: ChatAttachmentDto[],
  ): ChatImageAttachment[] {
    if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) {
      return [];
    }

    const sanitized: ChatImageAttachment[] = [];
    for (const item of rawAttachments.slice(0, 5)) {
      if (!item?.url || !isSafeAttachmentUrl(item.url)) continue;
      sanitized.push({
        url: item.url.trim(),
        ...(item.name ? { name: item.name.trim().slice(0, 255) } : {}),
        ...(item.mimeType ? { mimeType: item.mimeType.trim().slice(0, 100) } : {}),
        ...(typeof item.size === 'number' && item.size >= 0
          ? { size: item.size }
          : {}),
      });
    }
    return sanitized;
  }

  private async resolveTaskReferences(
    workspaceId: string,
    rawTaskIds?: string[],
  ): Promise<ChatTaskReference[]> {
    if (!Array.isArray(rawTaskIds) || rawTaskIds.length === 0) {
      return [];
    }
    if (!this.prisma.activity?.findMany) {
      return [];
    }

    const uniqueIds = Array.from(
      new Set(rawTaskIds.map((id) => id?.trim()).filter(Boolean)),
    ).slice(0, 10);
    if (uniqueIds.length === 0) return [];

    const tasks = await this.prisma.activity.findMany({
      where: {
        id: { in: uniqueIds },
        workspaceId,
      },
      select: {
        id: true,
        name: true,
        priority: true,
        status: true,
        stage: { select: { title: true, color: true } },
      },
    });

    const byId = new Map(tasks.map((t) => [t.id, t]));
    const ordered: ChatTaskReference[] = [];
    for (const id of uniqueIds) {
      const task = byId.get(id);
      if (!task) continue;
      ordered.push({
        id: task.id,
        name: task.name,
        priority: task.priority ?? null,
        status: task.status,
        stageTitle: task.stage?.title ?? null,
        stageColor: task.stage?.color ?? null,
      });
    }
    return ordered;
  }

  /** Soft-deletes a workspace chat message (author, workspace owner/admin, or SUPERADMIN). */
  async deleteMessage(
    workspaceId: string,
    messageId: string,
    userId: string,
  ) {
    const workspace = await this.workspaceAccess.verifyAccess(
      workspaceId,
      userId,
    );

    const message = await this.prisma.workspaceMessage.findUnique({
      where: { id: messageId },
    });

    if (!message || message.deletedAt || message.workspaceId !== workspaceId) {
      throw new NotFoundException('Không tìm thấy tin nhắn');
    }

    if (message.userId !== userId) {
      const isWorkspaceAdmin =
        workspace.ownerId === userId ||
        workspace.members.some(
          (m) =>
            m.role === WorkspaceRole.owner || m.role === WorkspaceRole.admin,
        );

      if (!isWorkspaceAdmin) {
        const actor = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { role: true },
        });
        if (actor?.role !== UserRole.SUPERADMIN) {
          throw new ForbiddenException('Bạn không có quyền xóa tin nhắn này');
        }
      }
    }

    await this.prisma.workspaceMessage.update({
      where: { id: messageId },
      data: { deletedAt: new Date() },
    });

    this.realtimeEvents?.emitWorkspaceChat(workspaceId, {
      action: 'deleted',
      workspaceId,
      messageId,
    });

    return { ok: true, messageId };
  }

  private async notifyChatMentions(
    workspaceId: string,
    workspaceName: string,
    messageId: string,
    actorName: string,
    content: string,
    actorId: string,
  ) {
    const mentionedIds = await resolveMentionedUserIds(
      this.prisma,
      workspaceId,
      content,
      actorId,
    );
    if (mentionedIds.length === 0) return;

    const snippet = content.slice(0, 140);
    const actionPath = `/dashboard/chat?messageId=${messageId}`;

    await Promise.all(
      mentionedIds.map((targetId) =>
        this.notificationsService!.notifyUser({
          userId: targetId,
          senderId: actorId,
          title: `${actorName} đã nhắc đến bạn trong "${workspaceName}"`,
          message: snippet,
          type: 'chat_mention',
          preferenceType: NotificationPreferenceType.task_comment,
          data: {
            workspaceId,
            messageId,
          },
          sendEmail: false,
          actionPath,
          actionLabel: 'Mở phòng chat',
          badge: 'Nhắc đến trong Chat',
        }),
      ),
    );
  }
}
