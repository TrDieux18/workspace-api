import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '@/decorators/roles.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import {
  CreateSemesterBlockDto,
  CreateSemesterDto,
  QuerySemesterDto,
  UpdateSemesterDto,
} from './dto/semester.dto';
import { SemestersService } from './semesters.service';

@ApiTags('Semesters')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('semesters')
export class SemestersController {
  constructor(private readonly semestersService: SemestersService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách học kỳ' })
  findAll(@Query() query: QuerySemesterDto) {
    return this.semestersService.findAll(query);
  }

  @Get('active')
  @ApiOperation({ summary: 'Lấy học kỳ đang diễn ra' })
  findActive() {
    return this.semestersService.findActive();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết học kỳ' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.semestersService.findOne(id);
  }

  @Post()
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Tạo học kỳ mới' })
  create(@Body() dto: CreateSemesterDto) {
    return this.semestersService.create(dto);
  }

  @Patch(':id')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Cập nhật học kỳ' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSemesterDto,
  ) {
    return this.semestersService.update(id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Xóa học kỳ' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.semestersService.remove(id);
  }

  @Post(':id/blocks')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Thêm block vào học kỳ' })
  createBlock(
    @Param('id', ParseUUIDPipe) semesterId: string,
    @Body() dto: CreateSemesterBlockDto,
  ) {
    return this.semestersService.createBlock(semesterId, dto);
  }

  @Delete(':id/blocks/:blockId')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Xóa block khỏi học kỳ' })
  removeBlock(
    @Param('id', ParseUUIDPipe) semesterId: string,
    @Param('blockId', ParseUUIDPipe) blockId: string,
  ) {
    return this.semestersService.removeBlock(semesterId, blockId);
  }
}
