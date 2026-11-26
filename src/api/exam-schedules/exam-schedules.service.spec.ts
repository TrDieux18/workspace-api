import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { describe, expect, it, vi } from 'vitest';
import { ExamSchedulesService } from './exam-schedules.service';

describe('ExamSchedulesService', () => {
  const createDeps = () => {
    const prisma = {
      examSchedule: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    return {
      prisma,
      service: new ExamSchedulesService(prisma as never),
    };
  };

  it('imports valid exam schedule rows from Excel buffer and collects row errors', async () => {
    const { service, prisma } = createDeps();

    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['STT', 'Ngày thi', 'Ca', 'Phòng thi', 'Mã môn', 'LỚP', 'GIÁM THỊ 1'],
      [1, '25/12/2026', 2, 'T301', 'PRO1014', 'WD19301', 'gv1'],
      [2, 'invalid-date', 1, 'T302', 'WEB204', 'WD19302', 'gv2'],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const result = await service.importFromBuffer({
      originalname: 'lich-thi.xlsx',
      mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: buffer.length,
      buffer,
    });

    expect(result.successCount).toBe(1);
    expect(result.failureCount).toBe(1);
    expect(result.errors[0].row).toBe(3);
    expect(prisma.examSchedule.createMany).toHaveBeenCalledTimes(1);
  });

  it('rejects non-Google Sheets URLs', async () => {
    const { service } = createDeps();
    await expect(
      service.importFromGoogleSheetUrl('https://evil.example.com/file.xlsx'),
    ).rejects.toThrow(BadRequestException);
  });
});
