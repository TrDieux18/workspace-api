import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CacheService } from '@/cache/cache.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { resolveMentionedUserIds } from '@/common/mention.util';
import { NotificationsService } from '@/api/notifications/notifications.service';
import { RealtimeEventsService } from '@/api/notifications/realtime-events.service';
import {
  ActivityPriority,
  ActivityStatus,
  ActivityType,
  AssigneeRole,
  AssignmentStatus,
  NotificationPreferenceType,
  ParticipantRole,
  ParticipantStatus,
  WorkspaceMemberStatus,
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
import {
  AssignUserDto,
  CreateCategoryDto,
  QueryActivityLogDto,
  UpdateAssigneeDto,
  UpdateParticipantsDto,
} from './dto/activity-extras.dto';

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  avatar: true,
};

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly realtimeEvents?: RealtimeEventsService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  private async getAccessibleWorkspaceIds(userId: string): Promise<string[]> {
    const workspaces = await this.prisma.workspace.findMany({
      where: {
        OR: [
          { ownerId: userId },
          {
            members: {
              some: { userId, status: WorkspaceMemberStatus.active },
            },
          },
        ],
      },
      select: { id: true },
    });
    return workspaces.map((w) => w.id);
  }

  async findAll(query: QueryActivityDto, userId: string) {
    const where: Record<string, any> = {};

    if (query.workspaceId) {
      await this.workspaceAccess.verifyAccess(query.workspaceId, userId);
      where.workspaceId = query.workspaceId;
    } else {
      const workspaceIds = await this.getAccessibleWorkspaceIds(userId);
      where.workspaceId = { in: workspaceIds };
    }

    if (query.stageId) where.stageId = query.stageId;
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.semesterId) where.semesterId = query.semesterId;
    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.type) where.type = query.type;

    if (query.parentId) {
      where.parentId = query.parentId;
    } else if (!query.includeSubTasks) {
      where.parentId = null;
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.assigneeId) {
      where.assignees = { some: { userId: query.assigneeId } };
    }

    const now = new Date();
    switch (query.queryType) {
      case 'assigned_to_me':
        where.assignees = { some: { userId } };
        break;
      case 'overdue':
        where.endTime = { lt: now };
        where.status = { not: ActivityStatus.completed };
        break;
      case 'today': {
        const startOfDay = new Date(now);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(now);
        endOfDay.setHours(23, 59, 59, 999);
        where.endTime = { gte: startOfDay, lte: endOfDay };
        break;
      }
      case 'completed':
        where.status = ActivityStatus.completed;
        break;
      case 'in_progress':
        where.status = ActivityStatus.in_progress;
        break;
      case 'todo':
        where.status = ActivityStatus.new;
        break;
      default:
        break;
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
        category: { select: { id: true, name: true } },
        semester: { select: { id: true, name: true, status: true } },
        assignees: {
          include: { user: { select: USER_SELECT } },
        },
        checklists: {
          include: { items: true },
        },
        _count: {
          select: {
            subTasks: true,
            comments: true,
            files: true,
            links: true,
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
        workspace: { select: { id: true, name: true } },
        category: true,
        semester: { select: { id: true, name: true, status: true, year: true } },
        parent: { select: { id: true, name: true } },
        subTasks: {
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          include: {
            stage: {
              select: { id: true, title: true, color: true, isCompleted: true },
            },
            assignees: {
              include: { user: { select: USER_SELECT } },
            },
          },
        },
        assignees: {
          include: { user: { select: USER_SELECT } },
        },
        followers: {
          include: { user: { select: USER_SELECT } },
        },
        participants: {
          include: { user: { select: USER_SELECT } },
        },
        checklists: {
          include: { items: { orderBy: { createdAt: 'asc' } } },
        },
        comments: {
          where: { parentCommentId: null },
          include: {
            user: { select: USER_SELECT },
            replies: {
              include: {
                user: { select: USER_SELECT },
                reactions: { include: { user: { select: USER_SELECT } } },
              },
              orderBy: { createdAt: 'asc' },
            },
            reactions: {
              include: { user: { select: USER_SELECT } },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        files: {
          include: { file: true },
          orderBy: { createdAt: 'desc' },
        },
        links: {
          orderBy: { createdAt: 'desc' },
        },
        feedbacks: {
          include: { user: { select: USER_SELECT } },
          orderBy: { submittedAt: 'desc' },
        },
        logs: {
          include: { user: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        },
        _count: {
          select: {
            subTasks: true,
            comments: true,
            files: true,
            links: true,
            feedbacks: true,
            eventFeedbacks: true,
          },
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

    let position = dto.position;
    if (position === undefined) {
      const lastActivity = await this.prisma.activity.findFirst({
        where: { workspaceId: dto.workspaceId, stageId },
        orderBy: { position: 'desc' },
      });
      position = lastActivity ? lastActivity.position + 1 : 0;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const activity = await tx.activity.create({
        data: {
          workspaceId: dto.workspaceId,
          stageId,
          categoryId: dto.categoryId,
          semesterId: dto.semesterId,
          parentId: dto.parentId,
          name: dto.name,
          description: dto.description,
          priority: dto.priority || ActivityPriority.medium,
          status: dto.status || ActivityStatus.new,
          type: dto.type || ActivityType.task,
          startTime: dto.startTime ? new Date(dto.startTime) : undefined,
          endTime: dto.endTime ? new Date(dto.endTime) : undefined,
          location: dto.location,
          onlineLink: dto.onlineLink,
          mandatory: dto.mandatory ?? false,
          estimateTime: dto.estimateTime,
          instructorCount: dto.instructorCount,
          studentCount: dto.studentCount,
          position,
        },
      });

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
          category: true,
          semester: { select: { id: true, name: true, status: true } },
          assignees: {
            include: { user: { select: USER_SELECT } },
          },
        },
      });
    });

    if (created && dto.assigneeIds?.length && this.notificationsService) {
      const targets = Array.from(new Set(dto.assigneeIds)).filter((id) => id !== userId);
      void Promise.all(
        targets.map((targetId) =>
          this.notificationsService!.notifyUser({
            userId: targetId,
            senderId: userId,
            title: `Bạn được giao công việc: ${created.name}`,
            message: `Bạn vừa được gán thực hiện công việc "${created.name}".`,
            type: 'task_assigned',
            preferenceType: NotificationPreferenceType.task_assigned,
            data: {
              activityId: created.id,
              workspaceId: dto.workspaceId,
              tab: 'details',
            },
            actionPath: `/dashboard?taskId=${created.id}&tab=details`,
            actionLabel: 'Mở công việc',
            badge: 'Giao việc',
          }),
        ),
      ).catch(() => undefined);
    }

    if (created) {
      this.realtimeEvents?.emitWorkspaceActivity(dto.workspaceId, {
        action: 'created',
        activityId: created.id,
        workspaceId: dto.workspaceId,
        actorId: userId,
      });
    }

    return created;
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

    const updated = await this.prisma.$transaction(async (tx) => {
      let status = dto.status;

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
          ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
          ...(dto.semesterId !== undefined && { semesterId: dto.semesterId }),
          ...(dto.parentId !== undefined && { parentId: dto.parentId }),
          ...(dto.priority && { priority: dto.priority }),
          ...(status && { status }),
          ...(dto.type && { type: dto.type }),
          ...(dto.startTime !== undefined && {
            startTime: dto.startTime ? new Date(dto.startTime) : null,
          }),
          ...(dto.endTime !== undefined && {
            endTime: dto.endTime ? new Date(dto.endTime) : null,
          }),
          ...(dto.location !== undefined && { location: dto.location }),
          ...(dto.onlineLink !== undefined && { onlineLink: dto.onlineLink }),
          ...(dto.mandatory !== undefined && { mandatory: dto.mandatory }),
          ...(dto.estimateTime !== undefined && { estimateTime: dto.estimateTime }),
          ...(dto.instructorCount !== undefined && { instructorCount: dto.instructorCount }),
          ...(dto.studentCount !== undefined && { studentCount: dto.studentCount }),
          ...(dto.position !== undefined && { position: dto.position }),
        },
      });

      if (dto.assigneeIds !== undefined) {
        await tx.activityAssignee.deleteMany({ where: { activityId: id } });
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
          category: true,
          semester: { select: { id: true, name: true, status: true } },
          assignees: {
            include: { user: { select: USER_SELECT } },
          },
          checklists: {
            include: { items: true },
          },
        },
      });
    });

    if (updated) {
      this.realtimeEvents?.emitWorkspaceActivity(activity.workspaceId, {
        action: 'updated',
        activityId: id,
        workspaceId: activity.workspaceId,
        actorId: userId,
      });
    }

    return updated;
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
          include: { user: { select: USER_SELECT } },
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

    this.realtimeEvents?.emitWorkspaceActivity(activity.workspaceId, {
      action: 'moved',
      activityId: id,
      workspaceId: activity.workspaceId,
      actorId: userId,
    });

    return updated;
  }

  async remove(id: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id } });
    if (!activity) {
      throw new NotFoundException('Không tìm thấy task/hoạt động');
    }
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    const deleted = await this.prisma.activity.delete({ where: { id } });
    this.realtimeEvents?.emitWorkspaceActivity(activity.workspaceId, {
      action: 'deleted',
      activityId: id,
      workspaceId: activity.workspaceId,
      actorId: userId,
    });
    return deleted;
  }

  // --- Categories ---

  async getCategories() {
    const fetchCategories = () =>
      this.prisma.activityCategory.findMany({
        orderBy: { name: 'asc' },
      });

    if (!this.cacheService) {
      return fetchCategories();
    }

    return this.cacheService.wrap(
      'activities:categories',
      300,
      fetchCategories,
    );
  }

  async createCategory(dto: CreateCategoryDto) {
    const existing = await this.prisma.activityCategory.findUnique({
      where: { name: dto.name.trim() },
    });
    if (existing) {
      throw new ConflictException('Danh mục này đã tồn tại');
    }

    const created = await this.prisma.activityCategory.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim(),
      },
    });
    await this.cacheService?.del('activities:categories');
    return created;
  }

  // --- Sub-activities & Progress ---

  async getSubActivities(activityId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activity.findMany({
      where: { parentId: activityId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      include: {
        stage: {
          select: { id: true, title: true, color: true, isCompleted: true },
        },
        assignees: {
          include: { user: { select: USER_SELECT } },
        },
      },
    });
  }

  async getProgress(activityId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    const [subTasks, checklistItems] = await Promise.all([
      this.prisma.activity.findMany({
        where: { parentId: activityId },
        select: { status: true },
      }),
      this.prisma.activityChecklistItem.findMany({
        where: { checklist: { activityId } },
        select: { isDone: true },
      }),
    ]);

    const totalSubTasks = subTasks.length;
    const completedSubTasks = subTasks.filter(
      (s) => s.status === ActivityStatus.completed,
    ).length;
    const totalChecklistItems = checklistItems.length;
    const completedChecklistItems = checklistItems.filter((i) => i.isDone).length;

    const totalUnits = totalSubTasks + totalChecklistItems;
    const completedUnits = completedSubTasks + completedChecklistItems;
    const percentage =
      totalUnits > 0 ? Math.round((completedUnits / totalUnits) * 100) : 0;

    return {
      totalSubTasks,
      completedSubTasks,
      totalChecklistItems,
      completedChecklistItems,
      percentage,
    };
  }

  // --- Assignees ---

  async getAssignees(activityId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activityAssignee.findMany({
      where: { activityId },
      include: { user: { select: USER_SELECT } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async assignUser(activityId: string, dto: AssignUserDto, currentUserId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true, name: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, currentUserId);

    const record = await this.prisma.activityAssignee.upsert({
      where: {
        activityId_userId: { activityId, userId: dto.userId },
      },
      create: {
        activityId,
        userId: dto.userId,
        role: dto.role || AssigneeRole.collaborator,
        status: dto.status || AssignmentStatus.pending,
        note: dto.note,
        assignedBy: currentUserId,
        assignedAt: new Date(),
      },
      update: {
        ...(dto.role && { role: dto.role }),
        ...(dto.status && { status: dto.status }),
        ...(dto.note !== undefined && { note: dto.note }),
      },
      include: { user: { select: USER_SELECT } },
    });

    await this.prisma.activityLog.create({
      data: {
        activityId,
        userId: currentUserId,
        action: 'assign',
        message: `Đã gán ${record.user.name || record.user.email} vào công việc`,
      },
    });

    if (dto.userId !== currentUserId && this.notificationsService) {
      void this.notificationsService
        .notifyUser({
          userId: dto.userId,
          senderId: currentUserId,
          title: `Bạn được giao công việc: ${activity.name}`,
          message: `Bạn vừa được gán thực hiện công việc "${activity.name}".`,
          type: 'task_assigned',
          preferenceType: NotificationPreferenceType.task_assigned,
          data: {
            activityId,
            workspaceId: activity.workspaceId,
            tab: 'details',
          },
          actionPath: `/dashboard?taskId=${activityId}&tab=details`,
          actionLabel: 'Mở công việc',
          badge: 'Giao việc',
        })
        .catch(() => undefined);
    }

    return record;
  }

  async updateAssignee(
    activityId: string,
    targetUserId: string,
    dto: UpdateAssigneeDto,
    currentUserId: string,
  ) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, currentUserId);

    const existing = await this.prisma.activityAssignee.findUnique({
      where: { activityId_userId: { activityId, userId: targetUserId } },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy người thực hiện này trong task');
    }

    return this.prisma.activityAssignee.update({
      where: { id: existing.id },
      data: {
        ...(dto.role && { role: dto.role }),
        ...(dto.status && { status: dto.status }),
        ...(dto.note !== undefined && { note: dto.note }),
      },
      include: { user: { select: USER_SELECT } },
    });
  }

  async removeAssignee(
    activityId: string,
    targetUserId: string,
    currentUserId: string,
  ) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, currentUserId);

    await this.prisma.activityAssignee.deleteMany({
      where: { activityId, userId: targetUserId },
    });
    return { message: 'Đã gỡ người thực hiện khỏi task' };
  }

  // --- Participants ---

  async getParticipants(activityId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activityParticipant.findMany({
      where: { activityId },
      include: { user: { select: USER_SELECT } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async updateParticipants(
    activityId: string,
    dto: UpdateParticipantsDto,
    currentUserId: string,
  ) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, currentUserId);

    await this.prisma.$transaction(async (tx) => {
      await tx.activityParticipant.deleteMany({ where: { activityId } });
      if (dto.participants.length > 0) {
        await tx.activityParticipant.createMany({
          data: dto.participants.map((p) => ({
            activityId,
            userId: p.userId,
            role: p.role || ParticipantRole.participant,
            status: p.status || ParticipantStatus.pending,
          })),
        });
      }
    });

    return this.prisma.activityParticipant.findMany({
      where: { activityId },
      include: { user: { select: USER_SELECT } },
    });
  }

  // --- Follows ---

  async getMyFollowedActivities(userId: string) {
    const follows = await this.prisma.activityFollow.findMany({
      where: { userId },
      include: {
        activity: {
          include: {
            stage: { select: { id: true, title: true, color: true } },
            workspace: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return follows.map((f) => f.activity);
  }

  async getFollowers(activityId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activityFollow.findMany({
      where: { activityId },
      include: { user: { select: USER_SELECT } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async batchFollow(activityId: string, userIds: string[], actorId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, actorId);

    if (userIds.length > 0) {
      await this.prisma.activityFollow.createMany({
        data: userIds.map((uid) => ({ activityId, userId: uid })),
        skipDuplicates: true,
      });
    }

    return this.getFollowers(activityId, actorId);
  }

  async batchUnfollow(activityId: string, userIds: string[], actorId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, actorId);

    if (userIds.length > 0) {
      await this.prisma.activityFollow.deleteMany({
        where: { activityId, userId: { in: userIds } },
      });
    }

    return { message: 'Đã cập nhật danh sách theo dõi' };
  }

  // --- Semester Bind & Activity Logs ---

  async linkSemester(activityId: string, semesterId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    const semester = await this.prisma.semester.findUnique({
      where: { id: semesterId },
      select: { id: true, name: true },
    });
    if (!semester) throw new NotFoundException('Không tìm thấy học kỳ');

    const updated = await this.prisma.activity.update({
      where: { id: activityId },
      data: { semesterId },
      include: {
        semester: { select: { id: true, name: true, status: true } },
      },
    });

    await this.prisma.activityLog.create({
      data: {
        activityId,
        userId,
        action: 'link_semester',
        message: `Đã gắn hoạt động vào học kỳ "${semester.name}"`,
      },
    });

    return updated;
  }

  async unlinkSemester(activityId: string, semesterId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true, semesterId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    if (activity.semesterId === semesterId) {
      await this.prisma.activity.update({
        where: { id: activityId },
        data: { semesterId: null },
      });
    }

    return { message: 'Đã bỏ liên kết học kỳ khỏi hoạt động' };
  }

  async getLogs(activityId: string, query: QueryActivityLogDto, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { workspaceId: true },
    });
    if (!activity) throw new NotFoundException('Không tìm thấy task');
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);

    return this.prisma.activityLog.findMany({
      where: {
        activityId,
        ...(query.action && { action: query.action }),
      },
      include: { user: { select: USER_SELECT } },
      orderBy: { createdAt: 'desc' },
      take: query.limit || 50,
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

    const comment = await this.prisma.activityComment.create({
      data: {
        activityId,
        userId,
        content: dto.content,
        parentCommentId: dto.parentCommentId,
      },
      include: {
        user: { select: USER_SELECT },
        replies: {
          include: {
            user: { select: USER_SELECT },
            reactions: { include: { user: { select: USER_SELECT } } },
          },
        },
        reactions: {
          include: { user: { select: USER_SELECT } },
        },
      },
    });

    this.realtimeEvents?.emitWorkspaceActivity(activity.workspaceId, {
      action: 'commented',
      activityId,
      workspaceId: activity.workspaceId,
      actorId: userId,
      commentId: comment.id,
    });

    if (this.notificationsService) {
      void this.notifyCommentWatchers({
        activityId,
        workspaceId: activity.workspaceId,
        activityName: activity.name,
        commentId: comment.id,
        parentCommentId: dto.parentCommentId,
        actorName: comment.user?.name || comment.user?.email || 'Thành viên',
        content: dto.content,
        actorId: userId,
      }).catch(() => undefined);
    }

    return comment;
  }

  private async notifyCommentWatchers(params: {
    activityId: string;
    workspaceId: string;
    activityName: string;
    commentId: string;
    parentCommentId?: string;
    actorName: string;
    content: string;
    actorId: string;
  }) {
    const {
      activityId,
      workspaceId,
      activityName,
      commentId,
      parentCommentId,
      actorName,
      content,
      actorId,
    } = params;

    const mentionedList = await resolveMentionedUserIds(
      this.prisma,
      workspaceId,
      content,
      actorId,
    );
    const mentionedUserIds = new Set(mentionedList);

    const [assignees, followers, participants, parentComment] = await Promise.all([
      this.prisma.activityAssignee.findMany({
        where: { activityId },
        select: { userId: true },
      }),
      this.prisma.activityFollow.findMany({
        where: { activityId },
        select: { userId: true },
      }),
      this.prisma.activityParticipant?.findMany
        ? this.prisma.activityParticipant.findMany({
            where: { activityId },
            select: { userId: true },
          })
        : Promise.resolve([]),
      parentCommentId && this.prisma.activityComment?.findUnique
        ? this.prisma.activityComment.findUnique({
            where: { id: parentCommentId },
            select: { userId: true },
          })
        : Promise.resolve(null),
    ]);

    const watcherTargets = Array.from(
      new Set([
        ...assignees.map((a) => a.userId),
        ...followers.map((f) => f.userId),
        ...participants.map((p) => p.userId),
        ...(parentComment?.userId ? [parentComment.userId] : []),
      ]),
    ).filter((uid) => uid !== actorId && !mentionedUserIds.has(uid));

    const snippet = content.trim().slice(0, 140);
    const actionPath = `/dashboard?taskId=${activityId}&tab=comments&commentId=${commentId}`;
    const baseData = {
      activityId,
      workspaceId,
      commentId,
      tab: 'comments',
    };

    await Promise.all([
      ...mentionedList.map((targetId) =>
        this.notificationsService!.notifyUser({
          userId: targetId,
          senderId: actorId,
          title: `${actorName} đã nhắc đến bạn trong "${activityName}"`,
          message: snippet,
          type: 'task_mention',
          preferenceType: NotificationPreferenceType.task_comment,
          data: baseData,
          sendEmail: true,
          actionPath,
          actionLabel: 'Xem trao đổi',
          badge: 'Nhắc đến bạn',
        }),
      ),
      ...watcherTargets.map((targetId) =>
        this.notificationsService!.notifyUser({
          userId: targetId,
          senderId: actorId,
          title: `${actorName} đã bình luận trong "${activityName}"`,
          message: snippet,
          type: 'task_comment',
          preferenceType: NotificationPreferenceType.task_comment,
          data: baseData,
          actionPath,
          actionLabel: 'Xem bình luận',
          badge: 'Bình luận mới',
        }),
      ),
    ]);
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
