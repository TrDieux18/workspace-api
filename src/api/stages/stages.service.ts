import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { ReorderStagesDto } from './dto/reorder-stages.dto';
import { StageGroupStatus } from '@prisma/client';

@Injectable()
export class StagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
  ) {}

  async findAll(workspaceId: string, userId: string) {
    if (!workspaceId) {
      throw new BadRequestException('workspaceId là bắt buộc');
    }

    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    return this.prisma.stage.findMany({
      where: { workspaceId },
      orderBy: { position: 'asc' },
      include: {
        _count: {
          select: { activities: true },
        },
      },
    });
  }

  async findOne(id: string, userId?: string) {
    const stage = await this.prisma.stage.findUnique({
      where: { id },
      include: {
        _count: {
          select: { activities: true },
        },
      },
    });

    if (!stage) {
      throw new NotFoundException('Không tìm thấy stage');
    }

    if (userId) {
      await this.workspaceAccess.verifyAccess(stage.workspaceId, userId);
    }

    return stage;
  }

  async create(dto: CreateStageDto, userId: string) {
    await this.workspaceAccess.verifyAdmin(dto.workspaceId, userId);

    let position = dto.position;
    if (position === undefined) {
      const lastStage = await this.prisma.stage.findFirst({
        where: { workspaceId: dto.workspaceId },
        orderBy: { position: 'desc' },
      });
      position = lastStage ? lastStage.position + 1 : 0;
    }

    return this.prisma.stage.create({
      data: {
        workspaceId: dto.workspaceId,
        title: dto.title,
        color: dto.color || '#3B82F6',
        stageGroup: dto.stageGroup || StageGroupStatus.active,
        position,
        isCompleted: dto.isCompleted || false,
      },
    });
  }

  async update(id: string, dto: UpdateStageDto, userId: string) {
    const stage = await this.findOne(id);
    await this.workspaceAccess.verifyAdmin(stage.workspaceId, userId);

    return this.prisma.stage.update({
      where: { id },
      data: dto,
    });
  }

  async remove(id: string, userId: string) {
    const stage = await this.findOne(id);
    await this.workspaceAccess.verifyAdmin(stage.workspaceId, userId);

    // Kiểm tra số lượng stage còn lại
    const totalStages = await this.prisma.stage.count({
      where: { workspaceId: stage.workspaceId },
    });

    if (totalStages <= 1) {
      throw new BadRequestException('Không thể xóa stage duy nhất của workspace');
    }

    // Nếu có tasks trong stage này, chuyển sang stage đầu tiên khác
    const targetStage = await this.prisma.stage.findFirst({
      where: {
        workspaceId: stage.workspaceId,
        id: { not: id },
      },
      orderBy: { position: 'asc' },
    });

    if (targetStage) {
      await this.prisma.activity.updateMany({
        where: { stageId: id },
        data: { stageId: targetStage.id },
      });
    }

    return this.prisma.stage.delete({
      where: { id },
    });
  }

  async reorder(dto: ReorderStagesDto, userId: string) {
    await this.workspaceAccess.verifyAdmin(dto.workspaceId, userId);

    const uniqueStageIds = Array.from(new Set(dto.stages.map((s) => s.id)));
    if (uniqueStageIds.length > 0) {
      const ownedCount = await this.prisma.stage.count({
        where: {
          id: { in: uniqueStageIds },
          workspaceId: dto.workspaceId,
        },
      });
      if (ownedCount !== uniqueStageIds.length) {
        throw new ForbiddenException(
          'Không thể sắp xếp stage không thuộc workspace này',
        );
      }
    }

    return this.prisma.$transaction(
      dto.stages.map((item) =>
        this.prisma.stage.update({
          where: { id: item.id },
          data: { position: item.position },
        }),
      ),
    );
  }
}
