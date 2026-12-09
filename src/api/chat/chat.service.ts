import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  NotificationPreferenceType,
  UserRole,
  WorkspaceRole,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { resolveMentionedUserIds } from '@/common/mention.util';
import { NotificationsService } from '@/api/notifications/notifications.service';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';
import type { CreateWorkspaceMessageDto } from './dto/chat.dto';

const MESSAGE_USER_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  avatar: true,
};

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
  ) {}

  /** Lists workspace general chat history in chronological order with cursor pagination. */
  async listMessages(
    workspaceId: string,
    userId: string,
    cursor?: string,
    limit = 50,
  ) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const safeLimit = Math.min(Math.max(limit || 50, 1), 100);
    const rows = await this.prisma.workspaceMessage.findMany({
      where: { workspaceId, deletedAt: null },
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

  /** Persists a chat message, broadcasts it to the workspace room, and notifies @mentions. */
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
    if (!trimmed) {
      throw new BadRequestException('Nội dung tin nhắn không được để trống');
    }
    if (trimmed.length > 2000) {
      throw new BadRequestException('Tin nhắn tối đa 2000 ký tự');
    }

    const created = await this.prisma.workspaceMessage.create({
      data: {
        workspaceId,
        userId,
        content: trimmed,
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

    if (this.notificationsService) {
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
