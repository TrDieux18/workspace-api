import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { MailService } from '@/mail/mail.service';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';
import {
  CloudinaryService,
  type UploadedBinaryFile,
} from '@/cloudinary/cloudinary.service';
import {
  StageGroupStatus,
  WorkspaceMemberStatus,
  WorkspaceMemberType,
  WorkspaceRole,
  WorkspaceVisibility,
} from '@prisma/client';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { UpdateViewSettingsDto } from './dto/update-view-settings.dto';
import { UpdateMemberRoleDto } from './dto/workspace-collaboration.dto';
import * as crypto from 'crypto';

interface SignedInvitePayload {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  exp: number;
}

const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
    private readonly mailService: MailService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly configService: ConfigService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
  ) {}

  private getInviteSecret(): string {
    return (
      this.configService.get<string>('AUTH_JWT_SECRET') ||
      process.env.AUTH_JWT_SECRET ||
      'dev-invite-secret'
    );
  }

  signInviteToken(payload: Omit<SignedInvitePayload, 'exp'>): string {
    const fullPayload: SignedInvitePayload = {
      ...payload,
      exp: Date.now() + INVITE_TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getInviteSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifySignedToken(token: string): SignedInvitePayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.getInviteSecret())
      .update(encoded)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (
      sigBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as SignedInvitePayload;
      if (
        !parsed.workspaceId ||
        !parsed.userId ||
        typeof parsed.exp !== 'number' ||
        parsed.exp <= Date.now()
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async create(dto: CreateWorkspaceDto, userId: string) {
    const inviteCode = crypto.randomBytes(6).toString('hex');

    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          name: dto.name,
          description: dto.description,
          visibility: dto.visibility,
          avatars: dto.avatars,
          inviteCode,
          ownerId: userId,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId,
          role: WorkspaceRole.owner,
          status: WorkspaceMemberStatus.active,
        },
      });

      const defaultStages = [
        {
          title: 'To Do',
          position: 0,
          color: '#64748B',
          stageGroup: StageGroupStatus.not_started,
          isBuiltIn: true,
          isCompleted: false,
        },
        {
          title: 'In Progress',
          position: 1,
          color: '#3B82F6',
          stageGroup: StageGroupStatus.active,
          isBuiltIn: true,
          isCompleted: false,
        },
        {
          title: 'Done',
          position: 2,
          color: '#10B981',
          stageGroup: StageGroupStatus.done,
          isBuiltIn: true,
          isCompleted: true,
        },
        {
          title: 'Closed',
          position: 3,
          color: '#94A3B8',
          stageGroup: StageGroupStatus.closed,
          isBuiltIn: true,
          isCompleted: true,
        },
      ];

      for (const stage of defaultStages) {
        await tx.stage.create({
          data: {
            workspaceId: workspace.id,
            ...stage,
          },
        });
      }

      await tx.workspaceViewSetting.create({
        data: {
          workspaceId: workspace.id,
          cardSize: 'medium',
          stackFields: false,
          showEmptyFields: false,
          maxVisibleAssignees: 3,
        },
      });

      return tx.workspace.findUnique({
        where: { id: workspace.id },
        include: {
          stages: { orderBy: { position: 'asc' } },
          viewSettings: true,
          owner: {
            select: { id: true, name: true, email: true, avatar: true },
          },
        },
      });
    });
  }

  async findAll(userId: string) {
    return this.prisma.workspace.findMany({
      where: {
        OR: [
          { ownerId: userId },
          {
            members: {
              some: {
                userId,
                status: WorkspaceMemberStatus.active,
              },
            },
          },
        ],
      },
      include: {
        owner: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        stages: {
          orderBy: { position: 'asc' },
        },
        members: {
          where: { status: WorkspaceMemberStatus.active },
          take: 10,
          include: {
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        },
        viewSettings: true,
        _count: {
          select: {
            members: true,
            activities: true,
            stages: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findOne(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        owner: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        stages: {
          orderBy: { position: 'asc' },
        },
        members: {
          where: { status: WorkspaceMemberStatus.active },
          include: {
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        },
        viewSettings: true,
        _count: {
          select: {
            members: true,
            activities: true,
          },
        },
      },
    });

    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }

    return workspace;
  }

  async update(workspaceId: string, dto: UpdateWorkspaceDto, userId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: dto,
    });
  }

  async updateAvatar(
    workspaceId: string,
    file: UploadedBinaryFile | undefined,
    userId: string,
  ) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    if (!file) {
      throw new BadRequestException('Vui lòng chọn tệp ảnh avatar');
    }
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Chỉ hỗ trợ định dạng tệp hình ảnh');
    }

    const uploaded = await this.cloudinaryService.uploadFile(file, {
      folder: `workspaces/${workspaceId}`,
      resourceType: 'image',
    });

    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { avatars: uploaded.url },
    });
  }

  async regenerateInviteCode(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    const inviteCode = crypto.randomBytes(6).toString('hex');
    const updated = await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { inviteCode },
      select: { id: true, inviteCode: true },
    });

    return updated;
  }

  async remove(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyOwner(workspaceId, userId);

    return this.prisma.workspace.delete({
      where: { id: workspaceId },
    });
  }

  async getMembers(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    return this.prisma.workspaceMember.findMany({
      where: { workspaceId, status: WorkspaceMemberStatus.active },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true, role: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getCurrentMemberInfo(workspaceId: string, userId: string) {
    const workspace = await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const member = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId, userId, status: WorkspaceMemberStatus.active },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true, role: true },
        },
      },
    });

    if (member) {
      return member;
    }

    return {
      workspaceId,
      userId,
      role: workspace.ownerId === userId ? WorkspaceRole.owner : WorkspaceRole.member,
      status: WorkspaceMemberStatus.active,
    };
  }

  async getMyInvitations(userId: string) {
    return this.prisma.workspaceMember.findMany({
      where: {
        userId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.invite,
      },
      include: {
        workspace: {
          select: {
            id: true,
            name: true,
            description: true,
            visibility: true,
            avatars: true,
            owner: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getInviteInfo(token: string) {
    const payload = this.verifySignedToken(token);
    if (payload) {
      const workspace = await this.prisma.workspace.findUnique({
        where: { id: payload.workspaceId },
        select: {
          id: true,
          name: true,
          description: true,
          visibility: true,
          avatars: true,
          owner: {
            select: { id: true, name: true, avatar: true },
          },
        },
      });
      if (!workspace) {
        throw new NotFoundException('Workspace không còn tồn tại');
      }
      return {
        kind: 'invite' as const,
        role: payload.role,
        workspace,
      };
    }

    const byCode = await this.prisma.workspace.findUnique({
      where: { inviteCode: token },
      select: {
        id: true,
        name: true,
        description: true,
        visibility: true,
        avatars: true,
        owner: {
          select: { id: true, name: true, avatar: true },
        },
      },
    });

    if (!byCode) {
      throw new NotFoundException('Liên kết mời không hợp lệ hoặc đã hết hạn');
    }

    return {
      kind: 'code' as const,
      role: WorkspaceRole.member,
      workspace: byCode,
    };
  }

  async verifyInviteToken(token: string, userId: string) {
    const payload = this.verifySignedToken(token);

    if (payload) {
      if (payload.userId !== userId) {
        throw new ForbiddenException('Liên kết mời này không dành cho tài khoản của bạn');
      }

      const workspace = await this.prisma.workspace.findUnique({
        where: { id: payload.workspaceId },
        select: { id: true, name: true },
      });
      if (!workspace) {
        throw new NotFoundException('Workspace không tồn tại');
      }

      const existing = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId },
        },
      });

      if (existing?.status === WorkspaceMemberStatus.active) {
        return {
          message: 'Bạn đã là thành viên của workspace này',
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          status: 'active',
        };
      }

      await this.prisma.workspaceMember.upsert({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId },
        },
        create: {
          workspaceId: workspace.id,
          userId,
          role: payload.role === WorkspaceRole.owner ? WorkspaceRole.member : payload.role,
          status: WorkspaceMemberStatus.active,
          type: WorkspaceMemberType.invite,
        },
        update: {
          status: WorkspaceMemberStatus.active,
        },
      });

      return {
        message: 'Tham gia workspace thành công',
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        status: 'active',
      };
    }

    const workspace = await this.prisma.workspace.findUnique({
      where: { inviteCode: token },
      select: { id: true, name: true, visibility: true, ownerId: true },
    });

    if (!workspace) {
      throw new NotFoundException('Mã mời không hợp lệ hoặc đã hết hạn');
    }

    const existing = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: workspace.id, userId },
      },
    });

    if (existing?.status === WorkspaceMemberStatus.active) {
      return {
        message: 'Bạn đã là thành viên của workspace này',
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        status: 'active',
      };
    }

    if (
      workspace.visibility === WorkspaceVisibility.public ||
      existing?.type === WorkspaceMemberType.invite
    ) {
      await this.prisma.workspaceMember.upsert({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId },
        },
        create: {
          workspaceId: workspace.id,
          userId,
          role: WorkspaceRole.member,
          status: WorkspaceMemberStatus.active,
          type: WorkspaceMemberType.normal,
        },
        update: {
          status: WorkspaceMemberStatus.active,
        },
      });

      return {
        message: 'Tham gia workspace thành công',
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        status: 'active',
      };
    }

    await this.requestJoin(workspace.id, userId);
    return {
      message: 'Workspace ở chế độ riêng tư, đã gửi yêu cầu tham gia để Admin duyệt',
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      status: 'pending',
    };
  }

  async inviteMember(workspaceId: string, dto: InviteMemberDto, userId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    if (!dto.email) {
      throw new BadRequestException('Email không được để trống');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
    });

    if (!targetUser) {
      throw new NotFoundException('Không tìm thấy người dùng với email này');
    }

    const role =
      dto.role === WorkspaceRole.admin ? WorkspaceRole.admin : WorkspaceRole.member;

    return this.prisma.workspaceMember.upsert({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: targetUser.id,
        },
      },
      create: {
        workspaceId,
        userId: targetUser.id,
        role,
        status: WorkspaceMemberStatus.active,
        type: WorkspaceMemberType.normal,
      },
      update: {
        role,
        status: WorkspaceMemberStatus.active,
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });
  }

  async invite(workspaceId: string, dto: InviteMemberDto, currentUserId: string) {
    const workspace = await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    const inviter = await this.prisma.user.findUnique({
      where: { id: currentUserId },
      select: { id: true, name: true, email: true },
    });

    const targetUsers = await this.resolveTargetUsers(dto);
    if (targetUsers.length === 0) {
      throw new NotFoundException('Không tìm thấy người dùng phù hợp để mời');
    }

    const targetIds = targetUsers.map((u) => u.id);
    const existing = await this.prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        userId: { in: targetIds },
        status: { in: [WorkspaceMemberStatus.active, WorkspaceMemberStatus.pending] },
      },
      select: { userId: true },
    });
    const existingIds = new Set(existing.map((e) => e.userId));
    const usersToInvite = targetUsers.filter((u) => !existingIds.has(u.id));

    if (usersToInvite.length === 0) {
      throw new BadRequestException(
        'Người dùng đã là thành viên hoặc đã có lời mời đang chờ',
      );
    }

    const inviteRole =
      dto.role === WorkspaceRole.admin ? WorkspaceRole.admin : WorkspaceRole.member;
    const inviterName = inviter?.name || inviter?.email || 'Quản trị viên';
    const frontendUrl = this.mailService.getFrontendUrl();

    const invitations = [];
    const emailResults = [];

    for (const target of usersToInvite) {
      const member = await this.prisma.workspaceMember.upsert({
        where: {
          workspaceId_userId: { workspaceId, userId: target.id },
        },
        create: {
          workspaceId,
          userId: target.id,
          role: inviteRole,
          status: WorkspaceMemberStatus.pending,
          type: WorkspaceMemberType.invite,
        },
        update: {
          role: inviteRole,
          status: WorkspaceMemberStatus.pending,
          type: WorkspaceMemberType.invite,
        },
        include: {
          user: {
            select: { id: true, name: true, email: true, avatar: true },
          },
        },
      });

      const token = this.signInviteToken({
        workspaceId,
        userId: target.id,
        role: inviteRole,
      });
      const inviteUrl = `${frontendUrl}/invite-members/${token}`;

      const inviteNotification = await this.prisma.notification.create({
        data: {
          userId: target.id,
          senderId: currentUserId,
          workspaceMemberId: member.id,
          title: 'Lời mời tham gia không gian làm việc',
          message: `${inviterName} đã mời bạn tham gia workspace "${workspace.name}"`,
          type: 'workspace_invite',
          data: {
            workspaceId,
            uri: `/invite-members/${token}`,
            actionPath: `/invite-members/${token}`,
          },
        },
      });
      this.realtimeEvents?.emitNotification(target.id, inviteNotification);

      const emailResult = await this.mailService.sendWorkspaceInvitation({
        to: target.email,
        workspaceName: workspace.name,
        inviterName,
        inviteUrl,
        role: inviteRole,
      });

      invitations.push(member);
      emailResults.push({
        email: target.email,
        sent: emailResult.sent,
        reason: emailResult.reason,
      });
    }

    return {
      message: 'Đã gửi lời mời thành công',
      invitedCount: invitations.length,
      invitations,
      emailResults,
    };
  }

  private async resolveTargetUsers(dto: InviteMemberDto) {
    const conditions: any[] = [];
    if (dto.email?.trim()) {
      conditions.push({ email: dto.email.trim().toLowerCase() });
    }
    if (dto.userIds && dto.userIds.length > 0) {
      conditions.push({ id: { in: dto.userIds } });
    }
    if (conditions.length === 0) {
      throw new BadRequestException('Vui lòng cung cấp email hoặc danh sách userIds');
    }

    return this.prisma.user.findMany({
      where: { OR: conditions, isActive: true },
      select: { id: true, name: true, email: true },
    });
  }

  async listPendingInvitations(workspaceId: string, currentUserId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    return this.prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.invite,
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeInvitation(
    workspaceId: string,
    targetUserId: string,
    currentUserId: string,
  ) {
    await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    const invitation = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId: targetUserId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.invite,
      },
    });

    if (!invitation) {
      throw new NotFoundException('Không tìm thấy lời mời đang chờ');
    }

    await this.prisma.workspaceMember.delete({ where: { id: invitation.id } });
    return { message: 'Đã thu hồi lời mời tham gia workspace' };
  }

  async acceptInvitation(workspaceId: string, userId: string) {
    const invitation = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.invite,
      },
    });

    if (!invitation) {
      throw new NotFoundException('Không tìm thấy lời mời hợp lệ');
    }

    await this.prisma.workspaceMember.update({
      where: { id: invitation.id },
      data: { status: WorkspaceMemberStatus.active },
    });

    return { message: 'Đã chấp nhận lời mời tham gia workspace' };
  }

  async rejectInvitation(workspaceId: string, userId: string) {
    const invitation = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.invite,
      },
    });

    if (!invitation) {
      throw new NotFoundException('Không tìm thấy lời mời hợp lệ');
    }

    await this.prisma.workspaceMember.delete({ where: { id: invitation.id } });
    return { message: 'Đã từ chối lời mời tham gia workspace' };
  }

  async requestJoin(workspaceId: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true, name: true },
    });
    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }

    const existing = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });

    if (
      existing &&
      (existing.status === WorkspaceMemberStatus.active ||
        existing.status === WorkspaceMemberStatus.pending)
    ) {
      throw new BadRequestException('Bạn đã là thành viên hoặc đã gửi yêu cầu trước đó');
    }

    const requester = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });

    const member = await this.prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId, userId } },
      create: {
        workspaceId,
        userId,
        role: WorkspaceRole.member,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.request_join,
      },
      update: {
        role: WorkspaceRole.member,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.request_join,
      },
    });

    const admins = await this.prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        role: { in: [WorkspaceRole.owner, WorkspaceRole.admin] },
        status: WorkspaceMemberStatus.active,
      },
      select: { userId: true },
    });

    const requesterName = requester?.name || requester?.email || 'Thành viên';
    if (admins.length > 0) {
      const notifications = await Promise.all(
        admins.map((a) =>
          this.prisma.notification.create({
            data: {
              userId: a.userId,
              senderId: userId,
              workspaceMemberId: member.id,
              title: 'Có yêu cầu tham gia workspace mới',
              message: `${requesterName} đã gửi yêu cầu tham gia "${workspace.name}"`,
              type: 'workspace_request_join',
              data: {
                workspaceId,
                uri: '/dashboard/members',
                actionPath: '/dashboard/members',
              },
            },
          }),
        ),
      );
      for (const notif of notifications) {
        this.realtimeEvents?.emitNotification(notif.userId, notif);
      }
    }

    return { message: 'Đã gửi yêu cầu tham gia workspace' };
  }

  async listJoinRequests(workspaceId: string, currentUserId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    return this.prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.request_join,
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async acceptJoinRequest(
    workspaceId: string,
    targetUserId: string,
    currentUserId: string,
  ) {
    const workspace = await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    const request = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId: targetUserId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.request_join,
      },
    });

    if (!request) {
      throw new NotFoundException('Không tìm thấy yêu cầu tham gia hợp lệ');
    }

    await this.prisma.workspaceMember.update({
      where: { id: request.id },
      data: { status: WorkspaceMemberStatus.active },
    });

    const acceptedNotification = await this.prisma.notification.create({
      data: {
        userId: targetUserId,
        senderId: currentUserId,
        workspaceMemberId: request.id,
        title: 'Yêu cầu tham gia đã được chấp nhận',
        message: `Bạn đã được duyệt vào workspace "${workspace.name}"`,
        type: 'workspace_request_accepted',
        data: {
          workspaceId,
          uri: '/dashboard',
          actionPath: '/dashboard',
        },
      },
    });
    this.realtimeEvents?.emitNotification(targetUserId, acceptedNotification);

    return { message: 'Đã duyệt yêu cầu tham gia workspace' };
  }

  async rejectJoinRequest(
    workspaceId: string,
    targetUserId: string,
    currentUserId: string,
  ) {
    const workspace = await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    const request = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId: targetUserId,
        status: WorkspaceMemberStatus.pending,
        type: WorkspaceMemberType.request_join,
      },
    });

    if (!request) {
      throw new NotFoundException('Không tìm thấy yêu cầu tham gia hợp lệ');
    }

    await this.prisma.workspaceMember.delete({ where: { id: request.id } });

    const rejectedNotification = await this.prisma.notification.create({
      data: {
        userId: targetUserId,
        senderId: currentUserId,
        title: 'Yêu cầu tham gia bị từ chối',
        message: `Yêu cầu tham gia workspace "${workspace.name}" chưa được chấp nhận`,
        type: 'workspace_request_rejected',
        data: { workspaceId, actionPath: '/dashboard' },
      },
    });
    this.realtimeEvents?.emitNotification(targetUserId, rejectedNotification);

    return { message: 'Đã từ chối yêu cầu tham gia workspace' };
  }

  async updateMemberRole(
    workspaceId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
    currentUserId: string,
  ) {
    const workspace = await this.workspaceAccess.verifyAdmin(workspaceId, currentUserId);

    if (dto.role === WorkspaceRole.owner) {
      throw new BadRequestException(
        'Vui lòng dùng chức năng chuyển quyền sở hữu để gán Owner',
      );
    }

    if (targetUserId === workspace.ownerId) {
      throw new ForbiddenException('Không thể thay đổi vai trò của Owner');
    }

    const member = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId: targetUserId,
        status: WorkspaceMemberStatus.active,
      },
    });

    if (!member) {
      throw new NotFoundException('Không tìm thấy thành viên đang hoạt động');
    }

    return this.prisma.workspaceMember.update({
      where: { id: member.id },
      data: { role: dto.role },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true, role: true },
        },
      },
    });
  }

  async transferOwnership(
    workspaceId: string,
    newOwnerId: string,
    currentOwnerId: string,
  ) {
    await this.workspaceAccess.verifyOwner(workspaceId, currentOwnerId);

    if (newOwnerId === currentOwnerId) {
      throw new BadRequestException('Không thể chuyển quyền sở hữu cho chính mình');
    }

    const targetMember = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId: newOwnerId,
        status: WorkspaceMemberStatus.active,
      },
    });

    if (!targetMember) {
      throw new BadRequestException(
        'Người nhận quyền phải là thành viên đang hoạt động trong workspace',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { ownerId: newOwnerId },
      });

      await tx.workspaceMember.updateMany({
        where: { workspaceId, userId: currentOwnerId },
        data: { role: WorkspaceRole.admin },
      });

      await tx.workspaceMember.update({
        where: { id: targetMember.id },
        data: { role: WorkspaceRole.owner },
      });
    });

    return { message: 'Chuyển quyền sở hữu workspace thành công' };
  }

  async leaveWorkspace(workspaceId: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true, ownerId: true },
    });

    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }

    if (workspace.ownerId === userId) {
      throw new BadRequestException(
        'Owner phải chuyển quyền sở hữu trước khi rời khỏi workspace',
      );
    }

    const member = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId,
        status: WorkspaceMemberStatus.active,
      },
    });

    if (!member) {
      throw new BadRequestException('Bạn không phải thành viên đang hoạt động');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.activityAssignee.deleteMany({
        where: {
          userId,
          activity: { workspaceId },
        },
      });
      await tx.workspaceMember.delete({ where: { id: member.id } });
    });

    return { message: 'Đã rời khỏi workspace thành công' };
  }

  async removeMember(workspaceId: string, memberOrUserId: string, userId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    const member = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        OR: [{ id: memberOrUserId }, { userId: memberOrUserId }],
      },
    });

    if (!member) {
      throw new NotFoundException('Không tìm thấy thành viên');
    }

    if (member.role === WorkspaceRole.owner) {
      throw new ForbiddenException('Không thể xóa chủ sở hữu khỏi workspace');
    }

    return this.prisma.workspaceMember.delete({
      where: { id: member.id },
    });
  }

  async updateViewSettings(
    workspaceId: string,
    dto: UpdateViewSettingsDto,
    userId: string,
  ) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    return this.prisma.workspaceViewSetting.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        cardSize: dto.cardSize || 'medium',
        stackFields: dto.stackFields ?? false,
        showEmptyFields: dto.showEmptyFields ?? false,
        maxVisibleAssignees: dto.maxVisibleAssignees ?? 3,
        fields: dto.fields ?? undefined,
      },
      update: {
        ...(dto.cardSize && { cardSize: dto.cardSize }),
        ...(dto.stackFields !== undefined && { stackFields: dto.stackFields }),
        ...(dto.showEmptyFields !== undefined && { showEmptyFields: dto.showEmptyFields }),
        ...(dto.maxVisibleAssignees !== undefined && { maxVisibleAssignees: dto.maxVisibleAssignees }),
        ...(dto.fields !== undefined && { fields: dto.fields }),
      },
    });
  }
}
