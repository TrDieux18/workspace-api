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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { Roles } from '@/decorators/roles.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { CreateUserDto, QueryUserDto, UpdateUserDto } from './dto/user.dto';
import { type UploadedExcelFile, UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM)
  @ApiOperation({ summary: 'Danh sách người dùng (phân trang & lọc)' })
  findAll(@Query() query: QueryUserDto) {
    return this.usersService.findAll(query);
  }

  @Get('all')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM)
  @ApiOperation({ summary: 'Alias danh sách người dùng' })
  findAllAlias(@Query() query: QueryUserDto) {
    return this.usersService.findAll(query);
  }

  @Get('export')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Xuất danh sách người dùng ra Excel (.xlsx)' })
  async exportUsers(
    @Res() res: Response,
    @Query('fields') fields?: string,
    @Query('limit') limit?: string,
  ) {
    const fieldList = fields ? fields.split(',').map((f) => f.trim()) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;
    const { buffer, filename } = await this.usersService.exportUsers(
      fieldList,
      Number.isFinite(limitNum) ? limitNum : undefined,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('import')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({ summary: 'Import người dùng từ file Excel' })
  importUsers(
    @UploadedFile() file: UploadedExcelFile | undefined,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.usersService.importUsers(file, actorRole);
  }

  @Post()
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM)
  @ApiOperation({ summary: 'Tạo người dùng mới' })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.usersService.create(dto, actorRole);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết người dùng' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.usersService.findOne(id, actorId, actorRole);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật người dùng' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.usersService.update(id, dto, actorId, actorRole);
  }

  @Patch(':id/toggle-active')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM)
  @ApiOperation({ summary: 'Bật/tắt trạng thái hoạt động người dùng' })
  toggleActive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.usersService.toggleActive(id, actorId, actorRole);
  }

  @Delete(':id')
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM)
  @ApiOperation({ summary: 'Xóa người dùng' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.usersService.remove(id, actorId, actorRole);
  }
}
