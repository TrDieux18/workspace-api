import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import {
  StageGroupStatus,
  WorkspaceMemberStatus,
  WorkspaceRole,
} from '@prisma/client';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { UpdateViewSettingsDto } from './dto/update-view-settings.dto';
import * as crypto from 'crypto';

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
  ) {}

  async create(dto: CreateWorkspaceDto, userId: string) {
    const inviteCode = crypto.randomBytes(6).toString('hex');

    return this.prisma.$transaction(async (tx) => {
      // 1. Tạo Workspace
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

      // 2. Thêm Owner vào WorkspaceMember
      await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId,
          role: WorkspaceRole.owner,
          status: WorkspaceMemberStatus.active,
        },
      });

      // 3. Khởi tạo 4 Stage chuẩn ClickUp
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

      // 4. Khởi tạo View Setting mặc định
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
          take: 5,
          include: {
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        },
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

  async remove(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyOwner(workspaceId, userId);

    return this.prisma.workspace.delete({
      where: { id: workspaceId },
    });
  }

  async getMembers(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    return this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true, role: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async inviteMember(workspaceId: string, dto: InviteMemberDto, userId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    const targetUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!targetUser) {
      throw new NotFoundException('Không tìm thấy người dùng với email này');
    }

    const existingMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: targetUser.id,
        },
      },
    });

    if (existingMember) {
      return this.prisma.workspaceMember.update({
        where: { id: existingMember.id },
        data: {
          role: dto.role || WorkspaceRole.member,
          status: WorkspaceMemberStatus.active,
        },
        include: {
          user: {
            select: { id: true, name: true, email: true, avatar: true },
          },
        },
      });
    }

    return this.prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: targetUser.id,
        role: dto.role || WorkspaceRole.member,
        status: WorkspaceMemberStatus.active,
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });
  }

  async removeMember(workspaceId: string, memberId: string, userId: string) {
    await this.workspaceAccess.verifyAdmin(workspaceId, userId);

    const member = await this.prisma.workspaceMember.findUnique({
      where: { id: memberId },
    });

    if (!member || member.workspaceId !== workspaceId) {
      throw new NotFoundException('Không tìm thấy thành viên');
    }

    if (member.role === WorkspaceRole.owner) {
      throw new ForbiddenException('Không thể xóa chủ sở hữu khỏi workspace');
    }

    return this.prisma.workspaceMember.delete({
      where: { id: memberId },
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
