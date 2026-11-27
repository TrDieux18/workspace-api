import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CacheService } from '@/cache/cache.service';
import { Prisma, SemesterStatus } from '@prisma/client';
import {
  CreateSemesterBlockDto,
  CreateSemesterDto,
  QuerySemesterDto,
  UpdateSemesterDto,
} from './dto/semester.dto';

const SEMESTER_INCLUDE = {
  blocks: { orderBy: { name: 'asc' as const } },
  _count: { select: { activities: true } },
};

function inferStatus(start: Date, end: Date, now = new Date()): SemesterStatus {
  if (now < start) return SemesterStatus.Upcoming;
  if (now <= end) return SemesterStatus.Ongoing;
  return SemesterStatus.Completed;
}

@Injectable()
export class SemestersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  async findAll(query: QuerySemesterDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.SemesterWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.year !== undefined && { year: query.year }),
      ...(query.q?.trim() && {
        name: { contains: query.q.trim(), mode: 'insensitive' },
      }),
    };

    const runQuery = async () => {
      const [items, total] = await Promise.all([
        this.prisma.semester.findMany({
          where,
          include: SEMESTER_INCLUDE,
          orderBy: { startDate: 'desc' },
          skip,
          take: limit,
        }),
        this.prisma.semester.count({ where }),
      ]);

      return {
        items,
        meta: {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    };

    if (!this.cacheService) {
      return runQuery();
    }

    const cacheKey = `semesters:list:${JSON.stringify({
      page,
      limit,
      status: query.status ?? null,
      year: query.year ?? null,
      q: query.q?.trim() ?? null,
    })}`;
    return this.cacheService.wrap(cacheKey, 60, runQuery);
  }

  async findActive() {
    const cached = await this.cacheService?.get<Record<string, unknown>>(
      'semesters:active',
    );
    if (cached) {
      return cached;
    }

    const semester = await this.prisma.semester.findFirst({
      where: { status: SemesterStatus.Ongoing },
      orderBy: { startDate: 'desc' },
      include: SEMESTER_INCLUDE,
    });

    if (!semester) {
      throw new NotFoundException('Không tìm thấy học kỳ đang diễn ra');
    }

    await this.cacheService?.set('semesters:active', semester, 120);
    return semester;
  }

  async findOne(id: string) {
    const semester = await this.prisma.semester.findUnique({
      where: { id },
      include: SEMESTER_INCLUDE,
    });

    if (!semester) {
      throw new NotFoundException('Không tìm thấy học kỳ');
    }

    return semester;
  }

  async create(dto: CreateSemesterDto) {
    const start = new Date(dto.startDate);
    const end = new Date(dto.endDate);
    if (start >= end) {
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    }

    const year = dto.year ?? start.getFullYear();
    const status = dto.status ?? inferStatus(start, end);

    await this.assertNoOverlapAndSingleOngoing(start, end, status);

    const created = await this.prisma.semester.create({
      data: {
        name: dto.name.trim(),
        startDate: start,
        endDate: end,
        description: dto.description?.trim() || null,
        status,
        year,
        ...(dto.blocks &&
          dto.blocks.length > 0 && {
            blocks: {
              create: dto.blocks.map((b) => ({ name: b.name.trim() })),
            },
          }),
      },
      include: SEMESTER_INCLUDE,
    });
    await this.cacheService?.delByPrefix('semesters:');
    return created;
  }

  async update(id: string, dto: UpdateSemesterDto) {
    const existing = await this.prisma.semester.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy học kỳ');
    }

    const start = dto.startDate ? new Date(dto.startDate) : existing.startDate;
    const end = dto.endDate ? new Date(dto.endDate) : existing.endDate;
    if (start >= end) {
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    }

    const status = dto.status ?? existing.status;
    await this.assertNoOverlapAndSingleOngoing(start, end, status, id);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.semester.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.startDate !== undefined && { startDate: start }),
          ...(dto.endDate !== undefined && { endDate: end }),
          ...(dto.description !== undefined && {
            description: dto.description?.trim() || null,
          }),
          ...(dto.status !== undefined && { status: dto.status }),
          ...(dto.year !== undefined && { year: dto.year }),
        },
      });

      if (dto.blocks !== undefined) {
        await tx.semesterBlock.deleteMany({ where: { semesterId: id } });
        if (dto.blocks.length > 0) {
          await tx.semesterBlock.createMany({
            data: dto.blocks.map((b) => ({
              semesterId: id,
              name: b.name.trim(),
            })),
          });
        }
      }

      return tx.semester.findUnique({
        where: { id },
        include: SEMESTER_INCLUDE,
      });
    });
    await this.cacheService?.delByPrefix('semesters:');
    return updated;
  }

  async remove(id: string) {
    const existing = await this.prisma.semester.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy học kỳ');
    }

    await this.prisma.semester.delete({ where: { id } });
    await this.cacheService?.delByPrefix('semesters:');
    return {
      success: true,
      message: 'Xóa học kỳ thành công',
    };
  }

  async createBlock(semesterId: string, dto: CreateSemesterBlockDto) {
    const semester = await this.prisma.semester.findUnique({
      where: { id: semesterId },
      include: { blocks: true },
    });
    if (!semester) {
      throw new NotFoundException('Không tìm thấy học kỳ');
    }

    const normalized = dto.name.trim();
    if (
      semester.blocks.some(
        (b) => b.name.toLowerCase() === normalized.toLowerCase(),
      )
    ) {
      throw new BadRequestException('Block với tên này đã tồn tại');
    }

    const block = await this.prisma.semesterBlock.create({
      data: {
        semesterId,
        name: normalized,
      },
    });
    await this.cacheService?.delByPrefix('semesters:');
    return block;
  }

  async removeBlock(semesterId: string, blockId: string) {
    const block = await this.prisma.semesterBlock.findFirst({
      where: { id: blockId, semesterId },
    });
    if (!block) {
      throw new NotFoundException('Không tìm thấy block học kỳ');
    }

    await this.prisma.semesterBlock.delete({ where: { id: blockId } });
    await this.cacheService?.delByPrefix('semesters:');
    return {
      success: true,
      message: 'Xóa block thành công',
    };
  }

  private async assertNoOverlapAndSingleOngoing(
    start: Date,
    end: Date,
    status: SemesterStatus,
    excludeId?: string,
  ) {
    const overlapping = await this.prisma.semester.findFirst({
      where: {
        ...(excludeId && { id: { not: excludeId } }),
        startDate: { lte: end },
        endDate: { gte: start },
      },
      select: { name: true },
    });

    if (overlapping) {
      throw new BadRequestException(
        `Kỳ học bị trùng thời gian với: ${overlapping.name}`,
      );
    }

    if (status === SemesterStatus.Ongoing) {
      const existingOngoing = await this.prisma.semester.findFirst({
        where: {
          status: SemesterStatus.Ongoing,
          ...(excludeId && { id: { not: excludeId } }),
        },
        select: { name: true },
      });

      if (existingOngoing) {
        throw new BadRequestException(
          `Đã có kỳ học đang diễn ra: "${existingOngoing.name}". Chỉ được có 1 kỳ học Ongoing tại một thời điểm.`,
        );
      }
    }
  }
}
