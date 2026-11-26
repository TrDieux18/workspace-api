import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantStatus } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  CreateTenantDto,
  QueryTenantDto,
  UpdateTenantDto,
} from './dto/tenant.dto';

const OWNER_SELECT = {
  id: true,
  name: true,
  email: true,
};

@Injectable()
export class TenantsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: QueryTenantDto) {
    const where: Record<string, any> = { isDeleted: false };

    if (query.status) {
      where.status = query.status;
    }

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { code: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
        { address: { contains: q, mode: 'insensitive' } },
      ];
    }

    return this.prisma.tenant.findMany({
      where,
      include: {
        owner: { select: OWNER_SELECT },
        _count: { select: { users: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id, isDeleted: false },
      include: {
        owner: { select: OWNER_SELECT },
        _count: { select: { users: true } },
      },
    });
    if (!tenant) {
      throw new NotFoundException('Không tìm thấy đơn vị (Tenant)');
    }
    return tenant;
  }

  async create(dto: CreateTenantDto) {
    const code = dto.code.trim().toUpperCase();
    const slug = code.toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const schemaName = `tenant_${slug}`.slice(0, 100);

    const existing = await this.prisma.tenant.findFirst({
      where: {
        OR: [{ code }, { schemaName }],
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(`Mã đơn vị "${code}" đã tồn tại`);
    }

    return this.prisma.tenant.create({
      data: {
        code,
        name: dto.name.trim(),
        address: dto.address?.trim() || null,
        status: dto.status || TenantStatus.active,
        schemaName,
        ownerId: dto.ownerId || null,
      },
      include: {
        owner: { select: OWNER_SELECT },
        _count: { select: { users: true } },
      },
    });
  }

  async update(id: string, dto: UpdateTenantDto) {
    await this.findOne(id);

    return this.prisma.tenant.update({
      where: { id },
      data: {
        ...(dto.name && { name: dto.name.trim() }),
        ...(dto.address !== undefined && { address: dto.address?.trim() || null }),
        ...(dto.status && { status: dto.status }),
        ...(dto.ownerId !== undefined && { ownerId: dto.ownerId || null }),
      },
      include: {
        owner: { select: OWNER_SELECT },
        _count: { select: { users: true } },
      },
    });
  }

  async toggleStatus(id: string) {
    const tenant = await this.findOne(id);
    const nextStatus =
      tenant.status === TenantStatus.active
        ? TenantStatus.inactive
        : TenantStatus.active;

    return this.prisma.tenant.update({
      where: { id },
      data: { status: nextStatus },
      include: {
        owner: { select: OWNER_SELECT },
        _count: { select: { users: true } },
      },
    });
  }

  async remove(id: string) {
    await this.findOne(id);

    return this.prisma.tenant.update({
      where: { id },
      data: {
        isDeleted: true,
        status: TenantStatus.inactive,
      },
    });
  }
}
