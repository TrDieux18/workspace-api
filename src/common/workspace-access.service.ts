import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CacheService } from '@/cache/cache.service';
import { PrismaService } from '@/prisma/prisma.service';
import { Prisma, WorkspaceMemberStatus, WorkspaceRole } from '@prisma/client';

const ACCESS_CACHE_TTL_SECONDS = 30;
type WorkspaceWithMembers = Prisma.WorkspaceGetPayload<{
  include: { members: true };
}>;

@Injectable()
export class WorkspaceAccessService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  async invalidateWorkspace(workspaceId: string) {
    await this.cacheService?.delByPrefix?.(`ws:access:${workspaceId}:`);
  }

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

  private async findWorkspaceWithMember(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceWithMembers> {
    const cacheKey = `ws:access:${workspaceId}:${userId}`;
    const cached = await this.cacheService?.get<WorkspaceWithMembers>(cacheKey);
    if (cached) {
      return cached;
    }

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

    // pt: 30s access cache eliminates 1 DB lookup per workspace/task/chat call
    void this.cacheService?.set?.(cacheKey, workspace, ACCESS_CACHE_TTL_SECONDS);

    return workspace;
  }
}
