import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import {
  ActivityPriority,
  ActivityStatus,
  ActivityType,
} from '@prisma/client';
import { CreateActivityDto } from './dto/create-activity.dto';
import { UpdateActivityDto } from './dto/update-activity.dto';
import { QueryActivityDto } from './dto/query-activity.dto';
import { MoveActivityDto } from './dto/move-activity.dto';
import {
  CreateChecklistDto,
  CreateChecklistItemDto,
  UpdateChecklistItemDto,
} from './dto/checklist.dto';
import { CreateCommentDto } from './dto/comment.dto';

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
  ) {}

  async findAll(query: QueryActivityDto, userId: string) {
    await this.workspaceAccess.verifyAccess(query.workspaceId, userId);

    const where: any = {
      workspaceId: query.workspaceId,
      ...(query.stageId && { stageId: query.stageId }),
      ...(query.status && { status: query.status }),
      ...(query.priority && { priority: query.priority }),
      ...(query.type && { type: query.type }),
    };

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.assigneeId) {
      where.assignees = {
        some: { userId: query.assigneeId },
      };
    }

    return this.prisma.activity.findMany({
      where,
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
      include: {
        stage: {
          select: {
            id: true,
            title: true,
            color: true,
            stageGroup: true,
            isCompleted: true,
          },
        },
        assignees: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatar: true,
              },
            },
          },
        },
        checklists: {
          include: {
            items: true,
          },
        },
        _count: {
          select: {
            comments: true,
            files: true,
            checklists: true,
          },
        },
      },
    });
  }

  async findOne(id: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id },
      include: {
        stage: true,
        workspace: {
          select: { id: true, name: true },
        },
        assignees: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatar: true,
              },
            },
          },
        },
        checklists: {
          include: {
            items: {
              orderBy: { createdAt: 'asc' },
            },
          },
        },
        comments: {
          where: { parentCommentId: null },
          include: {
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
            replies: {
              include: {
                user: {
                  select: { id: true, name: true, email: true, avatar: true },
                },
              },
              orderBy: { createdAt: 'asc' },
            },
            reactions: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        files: {
          include: { file: true },
        },
        logs: {
          include: {
            user: {
              select: { id: true, name: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!activity) {
      throw new NotFoundException('Không tìm thấy task/hoạt động');
    }

    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return activity;
  }

  async create(dto: CreateActivityDto, userId: string) {
    await this.workspaceAccess.verifyAccess(dto.workspaceId, userId);

    // Xác định Stage nếu chưa truyền
    let stageId = dto.stageId;
    if (!stageId) {
      const firstStage = await this.prisma.stage.findFirst({
        where: { workspaceId: dto.workspaceId },
        orderBy: { position: 'asc' },
      });
      if (!firstStage) {
        throw new BadRequestException('Workspace chưa có stage nào');
      }
      stageId = firstStage.id;
    }

    // Tính position kế tiếp trong stage
    let position = dto.position;
    if (position === undefined) {
      const lastActivity = await this.prisma.activity.findFirst({
        where: { workspaceId: dto.workspaceId, stageId },
        orderBy: { position: 'desc' },
      });
      position = lastActivity ? lastActivity.position + 1 : 0;
    }

    return this.prisma.$transaction(async (tx) => {
      const activity = await tx.activity.create({
        data: {
          workspaceId: dto.workspaceId,
          stageId,
          name: dto.name,
          description: dto.description,
          priority: dto.priority || ActivityPriority.medium,
          status: dto.status || ActivityStatus.new,
          type: dto.type || ActivityType.task,
          startTime: dto.startTime ? new Date(dto.startTime) : undefined,
          endTime: dto.endTime ? new Date(dto.endTime) : undefined,
          estimateTime: dto.estimateTime,
          position,
        },
      });

      // Gán Assignees nếu có
      if (dto.assigneeIds && dto.assigneeIds.length > 0) {
        await tx.activityAssignee.createMany({
          data: dto.assigneeIds.map((assigneeId) => ({
            activityId: activity.id,
            userId: assigneeId,
            assignedBy: userId,
            assignedAt: new Date(),
          })),
        });
      }

      // Ghi log
      await tx.activityLog.create({
        data: {
          activityId: activity.id,
          userId,
          action: 'create',
          message: `Đã tạo công việc "${activity.name}"`,
        },
      });

      return tx.activity.findUnique({
        where: { id: activity.id },
        include: {
          stage: true,
          assignees: {
            include: {
              user: {
                select: { id: true, name: true, email: true, avatar: true },
              },
            },
          },
        },
      });
    });
  }

  async update(id: string, dto: UpdateActivityDto, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id },
      include: { stage: true },
    });

    if (!activity) {
      throw new NotFoundException('Không tìm thấy task/hoạt động');
    }

    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.$transaction(async (tx) => {
      let status = dto.status;

      // Nếu chuyển stage và stage đó có isCompleted = true thì auto completed
      if (dto.stageId && dto.stageId !== activity.stageId) {
        const targetStage = await tx.stage.findUnique({
          where: { id: dto.stageId },
        });
        if (targetStage?.isCompleted && !dto.status) {
          status = ActivityStatus.completed;
        }
      }

      await tx.activity.update({
        where: { id },
        data: {
          ...(dto.name && { name: dto.name }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.stageId && { stageId: dto.stageId }),
          ...(dto.priority && { priority: dto.priority }),
          ...(status && { status }),
          ...(dto.type && { type: dto.type }),
          ...(dto.startTime !== undefined && {
            startTime: dto.startTime ? new Date(dto.startTime) : null,
          }),
          ...(dto.endTime !== undefined && {
            endTime: dto.endTime ? new Date(dto.endTime) : null,
          }),
          ...(dto.estimateTime !== undefined && { estimateTime: dto.estimateTime }),
          ...(dto.position !== undefined && { position: dto.position }),
        },
      });

      // Cập nhật assignees nếu có truyền mảng
      if (dto.assigneeIds !== undefined) {
        await tx.activityAssignee.deleteMany({
          where: { activityId: id },
        });

        if (dto.assigneeIds.length > 0) {
          await tx.activityAssignee.createMany({
            data: dto.assigneeIds.map((assigneeId) => ({
              activityId: id,
              userId: assigneeId,
              assignedBy: userId,
              assignedAt: new Date(),
            })),
          });
        }
      }

      // Ghi log
      await tx.activityLog.create({
        data: {
          activityId: id,
          userId,
          action: 'update',
          message: 'Đã cập nhật thông tin công việc',
        },
      });

      return tx.activity.findUnique({
        where: { id },
        include: {
          stage: true,
          assignees: {
            include: {
              user: {
                select: { id: true, name: true, email: true, avatar: true },
              },
            },
          },
          checklists: {
            include: { items: true },
          },
        },
      });
    });
  }

  async move(id: string, dto: MoveActivityDto, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id },
      include: { stage: true },
    });

    if (!activity) {
      throw new NotFoundException('Không tìm thấy task/hoạt động');
    }

    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    const targetStage = await this.prisma.stage.findUnique({
      where: { id: dto.targetStageId },
    });

    if (!targetStage) {
      throw new NotFoundException('Không tìm thấy stage đích');
    }

    const newStatus = targetStage.isCompleted
      ? ActivityStatus.completed
      : activity.status === ActivityStatus.completed
      ? ActivityStatus.in_progress
      : activity.status;

    const updated = await this.prisma.activity.update({
      where: { id },
      data: {
        stageId: dto.targetStageId,
        position: dto.newPosition ?? 0,
        status: newStatus,
      },
      include: {
        stage: true,
        assignees: {
          include: {
            user: { select: { id: true, name: true, email: true, avatar: true } },
          },
        },
      },
    });

    await this.prisma.activityLog.create({
      data: {
        activityId: id,
        userId,
        action: 'move_stage',
        message: `Đã chuyển công việc sang cột "${targetStage.title}"`,
      },
    });

    return updated;
  }

  async remove(id: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id },
    });

    if (!activity) {
      throw new NotFoundException('Không tìm thấy task/hoạt động');
    }

    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activity.delete({
      where: { id },
    });
  }

  // --- Checklist Subtasks ---
  async addChecklist(activityId: string, dto: CreateChecklistDto, userId: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activityChecklist.create({
      data: {
        activityId,
        name: dto.name,
      },
      include: { items: true },
    });
  }

  async removeChecklist(checklistId: string, userId: string) {
    const checklist = await this.prisma.activityChecklist.findUnique({
      where: { id: checklistId },
      include: { activity: true },
    });
    if (!checklist) throw new NotFoundException('Không tìm thấy checklist');
    await this.workspaceAccess.verifyAccess(checklist.activity.workspaceId, userId);

    return this.prisma.activityChecklist.delete({ where: { id: checklistId } });
  }

  async addChecklistItem(checklistId: string, dto: CreateChecklistItemDto, userId: string) {
    const checklist = await this.prisma.activityChecklist.findUnique({
      where: { id: checklistId },
      include: { activity: true },
    });
    if (!checklist) throw new NotFoundException('Không tìm thấy checklist');
    await this.workspaceAccess.verifyAccess(checklist.activity.workspaceId, userId);

    return this.prisma.activityChecklistItem.create({
      data: {
        checklistId,
        content: dto.content,
        isDone: false,
      },
    });
  }

  async updateChecklistItem(itemId: string, dto: UpdateChecklistItemDto, userId: string) {
    const item = await this.prisma.activityChecklistItem.findUnique({
      where: { id: itemId },
      include: { checklist: { include: { activity: true } } },
    });
    if (!item) throw new NotFoundException('Không tìm thấy checklist item');
    await this.workspaceAccess.verifyAccess(item.checklist.activity.workspaceId, userId);

    return this.prisma.activityChecklistItem.update({
      where: { id: itemId },
      data: {
        ...(dto.content !== undefined && { content: dto.content }),
        ...(dto.isDone !== undefined && { isDone: dto.isDone }),
      },
    });
  }

  async removeChecklistItem(itemId: string, userId: string) {
    const item = await this.prisma.activityChecklistItem.findUnique({
      where: { id: itemId },
      include: { checklist: { include: { activity: true } } },
    });
    if (!item) throw new NotFoundException('Không tìm thấy checklist item');
    await this.workspaceAccess.verifyAccess(item.checklist.activity.workspaceId, userId);

    return this.prisma.activityChecklistItem.delete({ where: { id: itemId } });
  }

  // --- Comments ---
  async addComment(activityId: string, dto: CreateCommentDto, userId: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activityComment.create({
      data: {
        activityId,
        userId,
        content: dto.content,
        parentCommentId: dto.parentCommentId,
      },
      include: {
        user: { select: { id: true, name: true, email: true, avatar: true } },
      },
    });
  }

  async removeComment(commentId: string, userId: string) {
    const comment = await this.prisma.activityComment.findUnique({
      where: { id: commentId },
      include: { activity: true },
    });
    if (!comment) throw new NotFoundException('Không tìm thấy bình luận');
    if (comment.userId !== userId) {
      throw new ForbiddenException('Chỉ người tạo mới có quyền xóa bình luận');
    }

    return this.prisma.activityComment.delete({ where: { id: commentId } });
  }
}
