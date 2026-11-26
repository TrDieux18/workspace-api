import { BadRequestException } from '@nestjs/common';
import { SemesterStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { SemestersService } from './semesters.service';

describe('SemestersService', () => {
  const createMockPrisma = () => ({
    semester: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'sem-1', name: 'Fall 2026', blocks: [] }),
      update: vi.fn(),
      delete: vi.fn(),
    },
    semesterBlock: {
      create: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      findFirst: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  });

  it('rejects startDate >= endDate', async () => {
    const prisma = createMockPrisma();
    const service = new SemestersService(prisma as never);
    await expect(
      service.create({
        name: 'Fall 2026',
        startDate: '2026-12-01',
        endDate: '2026-09-01',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects overlapping semester dates', async () => {
    const prisma = createMockPrisma();
    prisma.semester.findFirst.mockResolvedValueOnce({ name: 'Summer 2026' });
    const service = new SemestersService(prisma as never);

    await expect(
      service.create({
        name: 'Fall 2026',
        startDate: '2026-08-20',
        endDate: '2026-12-20',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces single Ongoing semester', async () => {
    const prisma = createMockPrisma();
    prisma.semester.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ name: 'Summer 2026' });
    const service = new SemestersService(prisma as never);

    await expect(
      service.create({
        name: 'Fall 2026',
        startDate: '2026-09-01',
        endDate: '2026-12-20',
        status: SemesterStatus.Ongoing,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate block name in a semester', async () => {
    const prisma = createMockPrisma();
    prisma.semester.findUnique.mockResolvedValueOnce({
      id: 'sem-1',
      blocks: [{ id: 'b-1', name: 'Block 1' }],
    });
    const service = new SemestersService(prisma as never);

    await expect(
      service.createBlock('sem-1', { name: 'block 1' }),
    ).rejects.toThrow(BadRequestException);
  });
});
