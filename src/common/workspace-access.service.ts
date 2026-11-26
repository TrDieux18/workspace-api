import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceMemberStatus, WorkspaceRole } from '@prisma/client';

@Injectable()
export class WorkspaceAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Verifies that the user owns or is an active member of the workspace. */
  async verifyAccess(workspaceId: string, userId: string) {
    const workspace = await this.findWorkspaceWithMember(workspaceId, userId);
    const isOwner = workspace.ownerId === userId;
    const isMember = workspace.members.length > 0;

    if (!isOwner && !isMember) {
      throw new ForbiddenException('Bạn không có quyền truy cập workspace này');
    }

    return workspace;
  }

  /** Verifies that the user is the workspace owner or an active admin. */
  async verifyAdmin(workspaceId: string, userId: string) {
    const workspace = await this.findWorkspaceWithMember(workspaceId, userId);
    const isOwner = workspace.ownerId === userId;
    const isAdmin =
      workspace.members.length > 0 &&
      (workspace.members[0].role === WorkspaceRole.owner ||
        workspace.members[0].role === WorkspaceRole.admin);

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException('Chỉ Owner hoặc Admin mới có quyền thực hiện');
    }

    return workspace;
  }

  /** Verifies that the user is the workspace owner. */
  async verifyOwner(workspaceId: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }

    if (workspace.ownerId !== userId) {
      throw new ForbiddenException('Chỉ Owner mới có quyền thực hiện');
    }

    return workspace;
  }

  private async findWorkspaceWithMember(workspaceId: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        members: {
          where: { userId, status: WorkspaceMemberStatus.active },
        },
      },
    });

    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }

    return workspace;
  }
}
