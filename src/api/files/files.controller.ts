import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { FilesService } from './files.service';

@ApiTags('Files')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Get()
  @ApiQuery({ name: 'workspaceId', required: false })
  @ApiOperation({ summary: 'Danh sách file đã tải lên' })
  findAll(
    @CurrentUser('id') userId: string,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.filesService.findAll(userId, workspaceId);
  }

  @Get('user/:userId')
  @ApiOperation({ summary: 'Danh sách file theo người dùng' })
  findByUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.filesService.findByUser(userId, actorId, actorRole);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết file' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') actorRole: UserRole,
  ) {
    return this.filesService.findOne(id, actorId, actorRole);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa mềm file' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.filesService.remove(id, userId);
  }
}
