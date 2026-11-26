import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { Roles } from '@/decorators/roles.decorator';
import type { UploadedBinaryFile } from '@/cloudinary/cloudinary.service';
import { ExamSchedulesService } from './exam-schedules.service';
import {
  CreateExamScheduleDto,
  ImportExamUrlDto,
  QueryExamScheduleDto,
} from './dto/exam-schedule.dto';

@ApiTags('Exam Schedules')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('exam-schedules')
export class ExamSchedulesController {
  constructor(private readonly examSchedulesService: ExamSchedulesService) {}

  @Get('template')
  @ApiOperation({ summary: 'Tải file Excel mẫu import lịch thi' })
  downloadTemplate(@Res({ passthrough: true }) res: Response) {
    const buffer = this.examSchedulesService.getTemplateBuffer();
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="exam-schedule-template.xlsx"',
    });
    return new StreamableFile(buffer);
  }

  @Post('import')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import lịch thi hàng loạt từ file Excel' })
  importExcel(@UploadedFile() file: UploadedBinaryFile | undefined) {
    return this.examSchedulesService.importFromBuffer(file);
  }

  @Post('import-url')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Import lịch thi từ Google Sheets URL' })
  importFromUrl(@Body() dto: ImportExamUrlDto) {
    return this.examSchedulesService.importFromGoogleSheetUrl(dto.url);
  }

  @Get()
  @ApiOperation({ summary: 'Danh sách lịch thi có phân trang và tìm kiếm' })
  findAll(@Query() query: QueryExamScheduleDto) {
    return this.examSchedulesService.findAll(query);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Thêm thủ công một lịch thi mới' })
  create(@Body() dto: CreateExamScheduleDto) {
    return this.examSchedulesService.create(dto);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Xóa lịch thi' })
  remove(@Param('id') id: string) {
    return this.examSchedulesService.remove(id);
  }
}
