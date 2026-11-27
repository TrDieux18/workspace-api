import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import * as XLSX from 'xlsx';
import { CacheService } from '@/cache/cache.service';
import { PrismaService } from '@/prisma/prisma.service';
import { UploadedBinaryFile } from '@/cloudinary/cloudinary.service';
import {
  CreateExamScheduleDto,
  QueryExamScheduleDto,
} from './dto/exam-schedule.dto';

interface ParsedExamSchedule {
  examDate: Date;
  examSession: number;
  building: string | null;
  campus: string | null;
  room: string | null;
  subjectCode: string | null;
  sessionCode: string | null;
  examType: string | null;
  className: string | null;
  lecturer: string | null;
  department: string | null;
  examiner1: string | null;
  examiner2: string | null;
}

const TEMPLATE_HEADERS = [
  'STT',
  'Ngày thi',
  'Ca',
  'Tòa nhà',
  'Campus',
  'Phòng thi',
  'Mã môn',
  'Mã ca thi',
  'Loại thi',
  'LỚP',
  'Giảng viên',
  'Bộ môn',
  'GIÁM THỊ 1',
  'GIÁM THỊ 2',
];

@Injectable()
export class ExamSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  async findAll(query: QueryExamScheduleDto) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: Record<string, any> = {};

    if (query.subjectCode?.trim()) {
      where.subjectCode = {
        contains: query.subjectCode.trim(),
        mode: 'insensitive',
      };
    }

    if (query.fromDate || query.toDate) {
      where.examDate = {
        ...(query.fromDate && { gte: new Date(query.fromDate) }),
        ...(query.toDate && { lte: new Date(query.toDate) }),
      };
    }

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { subjectCode: { contains: q, mode: 'insensitive' } },
        { className: { contains: q, mode: 'insensitive' } },
        { room: { contains: q, mode: 'insensitive' } },
        { building: { contains: q, mode: 'insensitive' } },
        { lecturer: { contains: q, mode: 'insensitive' } },
        { examiner1: { contains: q, mode: 'insensitive' } },
        { examiner2: { contains: q, mode: 'insensitive' } },
      ];
    }

    const runQuery = async () => {
      const [items, total] = await Promise.all([
        this.prisma.examSchedule.findMany({
          where,
          orderBy: [{ examDate: 'asc' }, { examSession: 'asc' }],
          skip,
          take: limit,
        }),
        this.prisma.examSchedule.count({ where }),
      ]);

      return { items, total, page, limit };
    };

    if (!this.cacheService) {
      return runQuery();
    }

    const cacheKey = `exam-schedules:list:${JSON.stringify({
      page,
      limit,
      subjectCode: query.subjectCode?.trim() || null,
      fromDate: query.fromDate || null,
      toDate: query.toDate || null,
      search: query.search?.trim() || null,
    })}`;
    return this.cacheService.wrap(cacheKey, 60, runQuery);
  }

  async create(dto: CreateExamScheduleDto) {
    const created = await this.prisma.examSchedule.create({
      data: {
        examDate: new Date(dto.examDate),
        examSession: dto.examSession,
        building: dto.building?.trim() || null,
        campus: dto.campus?.trim() || null,
        room: dto.room?.trim() || null,
        subjectCode: dto.subjectCode?.trim() || null,
        sessionCode: dto.sessionCode?.trim() || null,
        examType: dto.examType?.trim() || null,
        className: dto.className?.trim() || null,
        lecturer: dto.lecturer?.trim() || null,
        department: dto.department?.trim() || null,
        examiner1: dto.examiner1?.trim() || null,
        examiner2: dto.examiner2?.trim() || null,
      },
    });
    await this.cacheService?.delByPrefix('exam-schedules:');
    return created;
  }

  async remove(id: string) {
    const existing = await this.prisma.examSchedule.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy lịch thi');
    }
    const deleted = await this.prisma.examSchedule.delete({ where: { id } });
    await this.cacheService?.delByPrefix('exam-schedules:');
    return deleted;
  }

  getTemplateBuffer(): Buffer {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      TEMPLATE_HEADERS,
      [
        1,
        '25/12/2026',
        1,
        'Tòa T',
        'HN',
        'T301',
        'PRO1014',
        'CA1',
        'Thực hành',
        'WD19301',
        'nguyenvana',
        'CNTT',
        'giangvien1',
        'giangvien2',
      ],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, 'ExamSchedules');
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  private cellToText(value: unknown): string {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return String(value).trim();
    }
    return '';
  }

  private normalizeHeader(value: unknown): string {
    const raw = this.cellToText(value);
    if (!raw) return '';
    return raw
      .replace(/\s+/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .toLowerCase();
  }

  private parseExamDate(raw: unknown): Date {
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      return raw;
    }

    if (typeof raw === 'number' && !Number.isNaN(raw)) {
      return new Date(Date.UTC(1899, 11, 30) + Math.round(raw * 86400000));
    }

    const str = this.cellToText(raw);
    if (!str) {
      throw new Error('Ngày thi không được để trống');
    }

    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      const iso = new Date(str);
      if (!Number.isNaN(iso.getTime())) return iso;
    }

    const slashParts = str.split('/');
    if (slashParts.length === 3) {
      const p0 = Number.parseInt(slashParts[0], 10);
      const p1 = Number.parseInt(slashParts[1], 10);
      const p2 = Number.parseInt(slashParts[2], 10);
      if (!Number.isNaN(p0) && !Number.isNaN(p1) && !Number.isNaN(p2)) {
        const year = p2 < 100 ? 2000 + p2 : p2;
        const [day, month] = p1 > 12 ? [p1, p0] : [p0, p1];
        const parsed = new Date(Date.UTC(year, month - 1, day));
        if (!Number.isNaN(parsed.getTime())) return parsed;
      }
    }

    const fallback = new Date(str);
    if (!Number.isNaN(fallback.getTime())) {
      return fallback;
    }

    throw new Error(`Ngày thi không hợp lệ: "${str}"`);
  }

  async importFromBuffer(file: UploadedBinaryFile | undefined) {
    if (!file) {
      throw new BadRequestException('Vui lòng upload tệp Excel (.xlsx, .xls)');
    }

    const ext = file.originalname.toLowerCase().slice(file.originalname.lastIndexOf('.'));
    if (ext !== '.xlsx' && ext !== '.xls') {
      throw new BadRequestException('Chỉ hỗ trợ tệp Excel (.xlsx, .xls)');
    }

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    if (workbook.SheetNames.length === 0) {
      throw new BadRequestException('File Excel không có sheet nào');
    }

    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      defval: '',
      raw: true,
    });

    if (rows.length < 2) {
      throw new BadRequestException('File Excel phải có dòng tiêu đề và ít nhất 1 dòng dữ liệu');
    }

    let headerRowIndex = -1;
    let columnMap: Record<string, number> = {};

    const scanLimit = Math.min(5, rows.length);
    for (let r = 0; r < scanLimit; r++) {
      const candidate: Record<string, number> = {};
      const row = rows[r] || [];
      row.forEach((cell, idx) => {
        const norm = this.normalizeHeader(cell);
        if (!norm) return;
        if (norm === 'ngay thi' || (norm.includes('ngay') && norm.includes('thi'))) {
          candidate.examDate = idx;
        } else if (norm === 'ca' || norm === 'ca thi') {
          candidate.examSession = idx;
        } else if (norm === 'toa nha') {
          candidate.building = idx;
        } else if (norm === 'campus') {
          candidate.campus = idx;
        } else if (norm === 'phong thi' || norm === 'phong') {
          candidate.room = idx;
        } else if (norm === 'ma mon') {
          candidate.subjectCode = idx;
        } else if (norm === 'ma ca thi') {
          candidate.sessionCode = idx;
        } else if (norm === 'loai thi') {
          candidate.examType = idx;
        } else if (norm === 'lop') {
          candidate.className = idx;
        } else if (norm === 'giang vien') {
          candidate.lecturer = idx;
        } else if (norm === 'bo mon') {
          candidate.department = idx;
        } else if (norm === 'giam thi 1') {
          candidate.examiner1 = idx;
        } else if (norm === 'giam thi 2') {
          candidate.examiner2 = idx;
        }
      });

      if (candidate.examDate !== undefined && candidate.examSession !== undefined) {
        headerRowIndex = r;
        columnMap = candidate;
        break;
      }
    }

    if (headerRowIndex === -1) {
      throw new BadRequestException(
        'Không tìm thấy cột bắt buộc "Ngày thi" và "Ca" trong 5 dòng đầu của file Excel',
      );
    }

    const readStr = (row: unknown[], key: string, maxLen = 100): string | null => {
      const idx = columnMap[key];
      if (idx === undefined) return null;
      const text = this.cellToText(row[idx]);
      return text ? text.slice(0, maxLen) : null;
    };

    const validSchedules: ParsedExamSchedule[] = [];
    const errors: Array<{ row: number; error: string }> = [];

    for (let i = headerRowIndex + 1; i < rows.length; i++) {
      const row = rows[i] || [];
      const hasContent = row.some((c) => this.cellToText(c) !== '');
      if (!hasContent) continue;

      const rowNumber = i + 1;
      try {
        const rawDate = row[columnMap.examDate];
        const rawSession = row[columnMap.examSession];

        const examDate = this.parseExamDate(rawDate);
        const sessionText = this.cellToText(rawSession);
        const examSession = Number.parseInt(sessionText, 10);
        if (Number.isNaN(examSession) || examSession < 1) {
          throw new Error(`Ca thi không hợp lệ: "${sessionText}"`);
        }

        validSchedules.push({
          examDate,
          examSession,
          building: readStr(row, 'building', 100),
          campus: readStr(row, 'campus', 100),
          room: readStr(row, 'room', 100),
          subjectCode: readStr(row, 'subjectCode', 50),
          sessionCode: readStr(row, 'sessionCode', 50),
          examType: readStr(row, 'examType', 100),
          className: readStr(row, 'className', 100),
          lecturer: readStr(row, 'lecturer', 100),
          department: readStr(row, 'department', 100),
          examiner1: readStr(row, 'examiner1', 100),
          examiner2: readStr(row, 'examiner2', 100),
        });
      } catch (err) {
        errors.push({
          row: rowNumber,
          error: err instanceof Error ? err.message : 'Lỗi đọc dòng',
        });
      }
    }

    let successCount = 0;
    const CHUNK_SIZE = 100;
    for (let i = 0; i < validSchedules.length; i += CHUNK_SIZE) {
      const chunk = validSchedules.slice(i, i + CHUNK_SIZE);
      const inserted = await this.prisma.examSchedule.createMany({ data: chunk });
      successCount += inserted.count;
    }

    if (successCount > 0) {
      await this.cacheService?.delByPrefix('exam-schedules:');
    }

    return {
      successCount,
      failureCount: errors.length,
      errors,
    };
  }

  async importFromGoogleSheetUrl(url: string) {
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      throw new BadRequestException('URL không hợp lệ');
    }

    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'docs.google.com' ||
      !parsed.pathname.includes('/spreadsheets/d/')
    ) {
      throw new BadRequestException(
        'Chỉ hỗ trợ URL Google Sheets hợp lệ (https://docs.google.com/spreadsheets/d/...)',
      );
    }

    const match = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!match) {
      throw new BadRequestException('Không tìm thấy Spreadsheet ID trong URL');
    }

    const spreadsheetId = match[1];
    let gid = parsed.searchParams.get('gid');
    if (!gid && parsed.hash) {
      gid = parsed.hash.match(/gid=(\d+)/)?.[1] ?? null;
    }

    const exportUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx&gid=${gid}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`;

    const response = await fetch(exportUrl, {
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      throw new BadRequestException(
        `Không thể tải Google Sheets (${response.status} ${response.statusText})`,
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    return this.importFromBuffer({
      originalname: 'google-sheet.xlsx',
      mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: buffer.length,
      buffer,
    });
  }
}
