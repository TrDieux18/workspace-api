import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CacheService } from '@/cache/cache.service';
import { PrismaService } from '@/prisma/prisma.service';
import {
  Prisma,
  StageGroupStatus,
  UserRole,
  WorkspaceMemberStatus,
  WorkspaceRole,
  WorkspaceVisibility,
} from '@prisma/client';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import * as XLSX from 'xlsx';
import { CreateUserDto, QueryUserDto, UpdateUserDto } from './dto/user.dto';

const ROLE_RANK: Record<UserRole, number> = {
  SUPERADMIN: 4,
  CNBM: 3,
  TM: 2,
  GV: 1,
};

export const USER_SAFE_SELECT = {
  id: true,
  email: true,
  username: true,
  name: true,
  phone: true,
  major: true,
  dateOfBirth: true,
  role: true,
  avatar: true,
  isActive: true,
  tenantId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const HEADER_ALIASES: Record<string, string[]> = {
  name: ['họ và tên', 'họ tên', 'name', 'full name', 'hoten', 'ho va ten', 'ho ten'],
  username: ['username', 'tên đăng nhập', 'tendangnhap', 'ten dang nhap'],
  email: ['email'],
  phone: ['số điện thoại', 'phone', 'phone number', 'sodienthoai', 'sdt', 'so dien thoai'],
  role: ['vai trò', 'role', 'vaitro', 'vai tro'],
  dateOfBirth: ['ngày sinh', 'date of birth', 'dateofbirth', 'ngaysinh', 'dob', 'ngay sinh'],
  major: ['chuyên ngành', 'major', 'chuyennganh', 'chuyen nganh'],
  avatar: ['avatar', 'ảnh đại diện', 'anhdaidien', 'anh dai dien'],
};

const ROLE_ALIASES: Record<string, UserRole> = {
  cnbm: UserRole.CNBM,
  'chủ nhiệm bộ môn': UserRole.CNBM,
  'chu nhiem bo mon': UserRole.CNBM,
  tm: UserRole.TM,
  'trưởng môn': UserRole.TM,
  'truong mon': UserRole.TM,
  gv: UserRole.GV,
  'giảng viên': UserRole.GV,
  'giang vien': UserRole.GV,
};

export interface UploadedExcelFile {
  originalname: string;
  buffer: Buffer;
}

function cellToText(cell: unknown): string {
  if (typeof cell === 'string') return cell.trim();
  if (typeof cell === 'number' || typeof cell === 'boolean') {
    return String(cell).trim();
  }
  return '';
}

function normalizeHeader(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\u00A0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  async findAll(query: QueryUserDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = {
      ...(query.role && { role: query.role }),
      ...(query.isActive !== undefined && { isActive: query.isActive }),
    };

    if (query.q?.trim()) {
      const search = query.q.trim();
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const sortField = query.sortBy ?? 'createdAt';
    const sortOrder = query.order ?? 'desc';

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: USER_SAFE_SELECT,
        orderBy: { [sortField]: sortOrder },
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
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
  }

  async findOne(id: string, actorId?: string, actorRole?: UserRole) {
    if (
      actorId !== undefined &&
      actorId !== id &&
      actorRole !== UserRole.SUPERADMIN &&
      actorRole !== UserRole.CNBM
    ) {
      throw new ForbiddenException('Bạn không có quyền xem thông tin người dùng này');
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_SAFE_SELECT,
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    return user;
  }

  async create(dto: CreateUserDto, actorRole: UserRole) {
    const targetRole = dto.role ?? UserRole.GV;
    if (ROLE_RANK[actorRole] <= ROLE_RANK[targetRole]) {
      throw new ForbiddenException(
        `Bạn không có quyền tạo người dùng với vai trò ${targetRole}`,
      );
    }

    const normalizedEmail = dto.email.trim().toLowerCase();
    const existingEmail = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existingEmail) {
      throw new ConflictException('Email đã tồn tại trong hệ thống');
    }

    const baseUsername = (dto.username?.trim() || normalizedEmail.split('@')[0]).slice(0, 90);
    const existingUsername = await this.prisma.user.findUnique({
      where: { username: baseUsername },
      select: { id: true },
    });
    const username = existingUsername
      ? `${baseUsername}_${crypto.randomBytes(2).toString('hex')}`
      : baseUsername;

    const hashedPassword = await argon2.hash(dto.password || '123456');
    const inviteCode = crypto.randomBytes(6).toString('hex');

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: dto.name.trim(),
          email: normalizedEmail,
          username,
          password: hashedPassword,
          phone: dto.phone?.trim() || null,
          major: dto.major?.trim() || null,
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
          role: targetRole,
          avatar: dto.avatar || null,
        },
        select: USER_SAFE_SELECT,
      });

      const workspace = await tx.workspace.create({
        data: {
          name: `${user.name}'s Workspace`,
          visibility: WorkspaceVisibility.private,
          inviteCode,
          ownerId: user.id,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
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

      await tx.stage.createMany({
        data: defaultStages.map((s) => ({ ...s, workspaceId: workspace.id })),
      });

      await tx.workspaceViewSetting.create({
        data: {
          workspaceId: workspace.id,
          cardSize: 'medium',
          stackFields: false,
          showEmptyFields: false,
          maxVisibleAssignees: 3,
        },
      });

      return user;
    });
  }

  async update(id: string, dto: UpdateUserDto, actorId: string, actorRole: UserRole) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    const isSelf = actorId === id;
    if (!isSelf && !this.canManageTarget(actorRole, target.role)) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa người dùng này');
    }

    if (dto.role !== undefined) {
      if (isSelf) {
        throw new ForbiddenException('Bạn không thể tự thay đổi vai trò của mình');
      }
      if (dto.role === UserRole.SUPERADMIN && actorRole !== UserRole.SUPERADMIN) {
        throw new ForbiddenException('Chỉ SUPERADMIN mới có quyền gán vai trò SUPERADMIN');
      }
      if (actorRole !== UserRole.SUPERADMIN && ROLE_RANK[actorRole] <= ROLE_RANK[dto.role]) {
        throw new ForbiddenException(`Bạn không có quyền gán vai trò ${dto.role}`);
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.phone !== undefined && { phone: dto.phone.trim() || null }),
        ...(dto.major !== undefined && { major: dto.major.trim() || null }),
        ...(dto.dateOfBirth !== undefined && {
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
        }),
        ...(dto.role !== undefined && { role: dto.role }),
        ...(dto.avatar !== undefined && { avatar: dto.avatar || null }),
        ...(dto.isActive !== undefined && !isSelf && { isActive: dto.isActive }),
      },
      select: USER_SAFE_SELECT,
    });
    await this.cacheService?.del(`auth:user:${id}`);
    return updated;
  }

  async toggleActive(id: string, actorId: string, actorRole: UserRole) {
    if (id === actorId) {
      throw new ForbiddenException('Bạn không thể tự thay đổi trạng thái của mình');
    }

    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!target) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    if (!this.canManageTarget(actorRole, target.role)) {
      throw new ForbiddenException('Bạn không có quyền thay đổi trạng thái người dùng này');
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive: !target.isActive },
      select: USER_SAFE_SELECT,
    });
    await this.cacheService?.del(`auth:user:${id}`);
    return updated;
  }

  async remove(id: string, actorId: string, actorRole: UserRole) {
    if (id === actorId) {
      throw new ForbiddenException('Bạn không thể xóa chính mình');
    }

    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    if (!this.canManageTarget(actorRole, target.role)) {
      throw new ForbiddenException('Bạn không có quyền xóa người dùng này');
    }

    await this.prisma.user.delete({ where: { id } });
    await this.cacheService?.del(`auth:user:${id}`);
    return {
      success: true,
      message: 'Xóa người dùng thành công',
    };
  }

  async importUsers(file: UploadedExcelFile | undefined, actorRole: UserRole) {
    if (!file) {
      throw new BadRequestException('Vui lòng tải lên file Excel (.xlsx, .xls, .csv)');
    }

    const ext = file.originalname
      .toLowerCase()
      .slice(file.originalname.lastIndexOf('.'));
    if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
      throw new BadRequestException('Chỉ hỗ trợ định dạng .xlsx, .xls hoặc .csv');
    }

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      throw new BadRequestException('File Excel không có dữ liệu');
    }

    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
      header: 1,
      defval: '',
      raw: false,
    });

    if (rows.length < 2) {
      throw new BadRequestException('File phải có ít nhất 1 dòng tiêu đề và 1 dòng dữ liệu');
    }

    const normalizedAliasMap = new Map<string, string>();
    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      for (const alias of aliases) {
        normalizedAliasMap.set(normalizeHeader(alias), key);
      }
    }

    let headerRowIdx = -1;
    const colMap: Record<string, number> = {};

    for (let i = 0; i < Math.min(10, rows.length); i++) {
      const row = rows[i] || [];
      const candidate: Record<string, number> = {};
      row.forEach((cell, idx) => {
        const key = normalizedAliasMap.get(normalizeHeader(cellToText(cell)));
        if (key && candidate[key] === undefined) {
          candidate[key] = idx;
        }
      });
      if (candidate.email !== undefined && candidate.name !== undefined) {
        headerRowIdx = i;
        Object.assign(colMap, candidate);
        break;
      }
    }

    if (headerRowIdx === -1) {
      throw new BadRequestException(
        'Không tìm thấy cột tiêu đề hợp lệ (cần ít nhất cột Họ tên/Name và Email)',
      );
    }

    const errors: Array<{ row: number; email?: string; error: string }> = [];
    let successCount = 0;
    const dataRows = rows.slice(headerRowIdx + 1);
    let total = 0;

    for (let idx = 0; idx < dataRows.length; idx++) {
      const row = dataRows[idx] || [];
      const name = cellToText(row[colMap.name]);
      const email = cellToText(row[colMap.email]).toLowerCase();
      if (!name && !email) continue;
      total++;

      const rowNumber = headerRowIdx + 2 + idx;
      if (!name || !email) {
        errors.push({ row: rowNumber, email, error: 'Thiếu họ tên hoặc email' });
        continue;
      }

      const rawRole =
        colMap.role !== undefined ? normalizeHeader(cellToText(row[colMap.role])) : '';
      const mappedRole = rawRole ? (ROLE_ALIASES[rawRole] ?? UserRole.GV) : UserRole.GV;
      const rawDob =
        colMap.dateOfBirth !== undefined ? cellToText(row[colMap.dateOfBirth]) : '';
      const parsedDob =
        rawDob && !Number.isNaN(new Date(rawDob).getTime())
          ? new Date(rawDob).toISOString().slice(0, 10)
          : undefined;

      try {
        await this.create(
          {
            name,
            email,
            username:
              colMap.username !== undefined
                ? cellToText(row[colMap.username]) || undefined
                : undefined,
            phone:
              colMap.phone !== undefined
                ? cellToText(row[colMap.phone]) || undefined
                : undefined,
            major:
              colMap.major !== undefined
                ? cellToText(row[colMap.major]) || undefined
                : undefined,
            dateOfBirth: parsedDob,
            avatar:
              colMap.avatar !== undefined
                ? cellToText(row[colMap.avatar]) || undefined
                : undefined,
            role: mappedRole,
          },
          actorRole,
        );
        successCount++;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Không thể tạo người dùng';
        errors.push({ row: rowNumber, email, error: msg });
      }
    }

    return {
      total,
      successCount,
      failedCount: errors.length,
      errors,
    };
  }

  async exportUsers(fields?: string[], limit?: number) {
    const defaultFields = [
      'name',
      'username',
      'email',
      'phone',
      'role',
      'dateOfBirth',
      'major',
      'isActive',
    ];
    const allowedFields = new Set([
      'name',
      'username',
      'email',
      'phone',
      'role',
      'dateOfBirth',
      'major',
      'avatar',
      'isActive',
    ]);
    const exportFields =
      fields && fields.length > 0
        ? fields.filter((f) => allowedFields.has(f))
        : defaultFields;
    const finalFields = exportFields.length > 0 ? exportFields : defaultFields;

    const users = await this.prisma.user.findMany({
      select: USER_SAFE_SELECT,
      orderBy: { createdAt: 'desc' },
      ...(limit && limit > 0 && { take: limit }),
    });

    const rows = users.map((u) => {
      const record: Record<string, unknown> = {};
      for (const field of finalFields) {
        const val = u[field as keyof typeof u];
        if (field === 'dateOfBirth') {
          record[field] = val instanceof Date ? val.toISOString().slice(0, 10) : '';
        } else {
          record[field] = val ?? '';
        }
      }
      return record;
    });

    const worksheet = XLSX.utils.json_to_sheet(rows, { header: finalFields });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Users');
    const buffer = XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;

    return {
      buffer,
      filename: `users_export_${Date.now()}.xlsx`,
    };
  }

  private canManageTarget(actorRole: UserRole, targetRole: UserRole): boolean {
    if (actorRole === UserRole.SUPERADMIN) return true;
    if (actorRole === UserRole.CNBM) {
      return ROLE_RANK[actorRole] > ROLE_RANK[targetRole];
    }
    return false;
  }
}
