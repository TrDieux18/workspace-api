import { Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';
import { PresenceService } from '@/api/presence/presence.service';
import { ChatService } from '@/api/chat/chat.service';
import type { ChatAttachmentDto } from '@/api/chat/dto/chat.dto';

interface WorkspaceJoinPayload {
  workspaceId?: string;
}

interface ChatSendPayload {
  workspaceId?: string;
  content?: string;
  attachments?: ChatAttachmentDto[];
  taskIds?: string[];
}

interface ChatDeletePayload {
  workspaceId?: string;
  messageId?: string;
}

interface ChatTypingPayload {
  workspaceId?: string;
  isTyping?: boolean;
}

/**
 * WebSocket Gateway (`/realtime`) handling:
 * - Single-use ticket authentication (`auth: { ticket }`)
 * - Facebook-style Ping-Heart presence (`workspace:join`, `presence:ping`, multi-tab disconnect)
 * - Real-time workspace chat (`chat:send`, `chat:delete`, `chat:typing`)
 * - Pub/Sub fan-out for notifications, activities/comments, chat, and presence
 */
@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  /** Tracks workspaceId -> (userId -> active socket IDs) for accurate multi-tab presence. */
  private readonly workspaceSockets = new Map<
    string,
    Map<string, Set<string>>
  >();
  private readonly socketWorkspace = new Map<string, string>();
  private unsubscribeBus: (() => void) | null = null;

  constructor(
    private readonly realtimeEvents: RealtimeEventsService,
    private readonly workspaceAccess: WorkspaceAccessService,
    private readonly presenceService: PresenceService,
    private readonly chatService: ChatService,
  ) {}

  afterInit() {
    this.unsubscribeBus?.();
    this.unsubscribeBus = this.realtimeEvents.onEvent((event) => {
      if (!this.server) return;

      switch (event.kind) {
        case 'notification':
          this.server
            .to(this.userRoom(event.userId))
            .emit('notification:new', event.payload);
          break;
        case 'activity':
          this.server
            .to(this.workspaceRoom(event.workspaceId))
            .emit('activity:changed', event.payload);
          break;
        case 'chat':
          this.server
            .to(this.workspaceRoom(event.workspaceId))
            .emit(
              event.payload.action === 'deleted'
                ? 'chat:deleted'
                : 'chat:message',
              event.payload,
            );
          break;
        case 'presence':
          this.server
            .to(this.workspaceRoom(event.workspaceId))
            .emit('presence:updated', event.payload);
          break;
      }
    });
  }

  onModuleDestroy() {
    this.unsubscribeBus?.();
    this.unsubscribeBus = null;
  }

  async handleConnection(client: Socket) {
    const rawTicket =
      (typeof client.handshake.auth?.ticket === 'string'
        ? client.handshake.auth.ticket
        : undefined) ||
      (typeof client.handshake.query?.ticket === 'string'
        ? client.handshake.query.ticket
        : undefined);

    if (!rawTicket) {
      client.emit('auth:error', { message: 'Missing WebSocket ticket' });
      client.disconnect(true);
      return;
    }

    const verified = await this.realtimeEvents.consumeWsTicket(rawTicket);
    if (!verified?.userId) {
      client.emit('auth:error', {
        message: 'Invalid or expired WebSocket ticket',
      });
      client.disconnect(true);
      return;
    }

    client.data.userId = verified.userId;
    await client.join(this.userRoom(verified.userId));
  }

  async handleDisconnect(client: Socket) {
    const userId = client.data?.userId as string | undefined;
    if (!userId) return;
    await this.detachSocketFromWorkspace(client, userId);
  }

  @SubscribeMessage('workspace:join')
  async handleWorkspaceJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: WorkspaceJoinPayload,
  ) {
    const userId = this.requireUserId(client);
    const workspaceId = payload?.workspaceId?.trim();
    if (!workspaceId) {
      throw new WsException('Thiếu workspaceId');
    }

    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const previousWorkspaceId = this.socketWorkspace.get(client.id);
    if (previousWorkspaceId && previousWorkspaceId !== workspaceId) {
      await this.detachSocketFromWorkspace(client, userId);
    }

    await client.join(this.workspaceRoom(workspaceId));
    this.trackSocket(workspaceId, userId, client.id);

    const heartbeatResult = await this.presenceService.heartbeat(
      workspaceId,
      userId,
      true,
    );
    const snapshot = await this.presenceService.getWorkspacePresence(
      workspaceId,
      userId,
      true,
    );

    return {
      ok: true,
      serverTime: heartbeatResult.serverTime,
      ...snapshot,
    };
  }

  @SubscribeMessage('workspace:leave')
  async handleWorkspaceLeave(@ConnectedSocket() client: Socket) {
    const userId = this.requireUserId(client);
    await this.detachSocketFromWorkspace(client, userId);
    return { ok: true };
  }

  @SubscribeMessage('presence:ping')
  async handlePresencePing(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: WorkspaceJoinPayload,
  ) {
    const userId = this.requireUserId(client);
    const workspaceId =
      payload?.workspaceId?.trim() || this.socketWorkspace.get(client.id);
    if (!workspaceId) {
      throw new WsException('Chưa tham gia workspace');
    }

    const joinedWorkspaceId = this.socketWorkspace.get(client.id);
    if (joinedWorkspaceId !== workspaceId) {
      await this.workspaceAccess.verifyAccess(workspaceId, userId);
      this.trackSocket(workspaceId, userId, client.id);
      await client.join(this.workspaceRoom(workspaceId));
    }

    return this.presenceService.heartbeat(workspaceId, userId, true);
  }

  @SubscribeMessage('chat:send')
  async handleChatSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatSendPayload,
  ) {
    const userId = this.requireUserId(client);
    const workspaceId =
      payload?.workspaceId?.trim() || this.socketWorkspace.get(client.id);
    const content = typeof payload?.content === 'string' ? payload.content : '';
    const attachments = Array.isArray(payload?.attachments)
      ? payload.attachments
      : undefined;
    const taskIds = Array.isArray(payload?.taskIds) ? payload.taskIds : undefined;

    if (!workspaceId) {
      throw new WsException('Thiếu workspaceId');
    }
    if (!content.trim() && !attachments?.length && !taskIds?.length) {
      throw new WsException('Nội dung tin nhắn không được để trống');
    }
    if (content.trim().length > 2000) {
      throw new WsException('Tin nhắn tối đa 2000 ký tự');
    }

    const message = await this.chatService.sendMessage(workspaceId, userId, {
      content,
      attachments,
      taskIds,
    });
    return { ok: true, message };
  }

  @SubscribeMessage('chat:delete')
  async handleChatDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatDeletePayload,
  ) {
    const userId = this.requireUserId(client);
    const workspaceId =
      payload?.workspaceId?.trim() || this.socketWorkspace.get(client.id);
    const messageId = payload?.messageId?.trim();

    if (!workspaceId || !messageId) {
      throw new WsException('Thiếu workspaceId hoặc messageId');
    }

    await this.chatService.deleteMessage(workspaceId, messageId, userId);
    return { ok: true, messageId };
  }

  @SubscribeMessage('chat:typing')
  handleChatTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatTypingPayload,
  ) {
    const userId = this.requireUserId(client);
    const workspaceId =
      payload?.workspaceId?.trim() || this.socketWorkspace.get(client.id);
    if (!workspaceId || this.socketWorkspace.get(client.id) !== workspaceId) {
      return;
    }

    client.to(this.workspaceRoom(workspaceId)).emit('chat:typing', {
      workspaceId,
      userId,
      isTyping: Boolean(payload?.isTyping),
    });
  }

  private requireUserId(client: Socket): string {
    const userId = client.data?.userId as string | undefined;
    if (!userId) {
      throw new WsException('Chưa xác thực kết nối WebSocket');
    }
    return userId;
  }

  private trackSocket(workspaceId: string, userId: string, socketId: string) {
    this.socketWorkspace.set(socketId, workspaceId);
    let userMap = this.workspaceSockets.get(workspaceId);
    if (!userMap) {
      userMap = new Map();
      this.workspaceSockets.set(workspaceId, userMap);
    }
    let sockets = userMap.get(userId);
    if (!sockets) {
      sockets = new Set();
      userMap.set(userId, sockets);
    }
    sockets.add(socketId);
  }

  private async detachSocketFromWorkspace(client: Socket, userId: string) {
    const workspaceId = this.socketWorkspace.get(client.id);
    if (!workspaceId) return;

    this.socketWorkspace.delete(client.id);
    try {
      await client.leave(this.workspaceRoom(workspaceId));
    } catch (error) {
      this.logger.debug(
        `Socket leave skipped: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }

    const userMap = this.workspaceSockets.get(workspaceId);
    if (!userMap) return;

    const userSockets = userMap.get(userId);
    if (userSockets) {
      userSockets.delete(client.id);
      if (userSockets.size === 0) {
        userMap.delete(userId);
        await this.presenceService.markOffline(workspaceId, userId);
      }
    }
    if (userMap.size === 0) {
      this.workspaceSockets.delete(workspaceId);
    }
  }

  private userRoom(userId: string): string {
    return `user:${userId}`;
  }

  private workspaceRoom(workspaceId: string): string {
    return `ws:${workspaceId}`;
  }
}
