import { ConflictException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const createMockPrisma = () => {
    const tx = {
      user: { create: vi.fn().mockResolvedValue({ id: 'u-1', name: 'A', email: 'a@x.com', role: UserRole.GV }) },
      workspace: { create: vi.fn().mockResolvedValue({ id: 'ws-1' }) },
      workspaceMember: { create: vi.fn().mockResolvedValue({}) },
      stage: { createMany: vi.fn().mockResolvedValue({}) },
      workspaceViewSetting: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        delete: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      $transaction: vi.fn((cb: (t: typeof tx) => unknown) => cb(tx)),
    };
    return { prisma, tx };
  };

  it('prevents CNBM from creating SUPERADMIN or CNBM', async () => {
    const { prisma } = createMockPrisma();
    const service = new UsersService(prisma as never);
    await expect(
      service.create({ name: 'Boss', email: 'b@x.com', role: UserRole.CNBM }, UserRole.CNBM),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects duplicate email on create', async () => {
    const { prisma } = createMockPrisma();
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'existing' });
    const service = new UsersService(prisma as never);
    await expect(
      service.create({ name: 'A', email: 'a@x.com', role: UserRole.GV }, UserRole.SUPERADMIN),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks self toggleActive and self remove', async () => {
    const { prisma } = createMockPrisma();
    const service = new UsersService(prisma as never);
    await expect(
      service.toggleActive('u-1', 'u-1', UserRole.SUPERADMIN),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.remove('u-1', 'u-1', UserRole.SUPERADMIN),
    ).rejects.toThrow(ForbiddenException);
  });

  it('imports valid rows and reports invalid rows from Excel buffer', async () => {
    const { prisma } = createMockPrisma();
    const service = new UsersService(prisma as never);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Họ và tên', 'Email', 'Vai trò'],
      ['Nguyen Van A', 'nva@ptit.edu.vn', 'GV'],
      ['Missing Email', '', 'GV'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const result = await service.importUsers(
      { originalname: 'users.xlsx', buffer },
      UserRole.SUPERADMIN,
    );

    expect(result.total).toBe(2);
    expect(result.successCount).toBe(1);
    expect(result.failedCount).toBe(1);
  });
});
