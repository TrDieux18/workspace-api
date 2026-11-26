import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { ActivitiesService } from './activities.service';
import { CreateActivityDto } from './dto/create-activity.dto';
import { UpdateActivityDto } from './dto/update-activity.dto';
import { QueryActivityDto } from './dto/query-activity.dto';
import { MoveActivityDto } from './dto/move-activity.dto';
import {
  CreateChecklistDto,
  CreateChecklistItemDto,
  UpdateChecklistItemDto,
} from './dto/checklist.dto';
import { CreateCommentDto } from './dto/comment.dto';

@ApiTags('Activities (Tasks)')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các task trong workspace (có filter theo stage, priority, status, assignee, search)' })
  findAll(@Query() query: QueryActivityDto, @CurrentUser('id') userId: string) {
    return this.activitiesService.findAll(query, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Lấy chi tiết task kèm checklists, comments, assignees, logs và files' })
  findOne(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.findOne(id, userId);
  }

  @Post()
  @ApiOperation({ summary: 'Tạo công việc mới (tự động đưa vào stage đầu tiên nếu chưa chọn)' })
  create(@Body() dto: CreateActivityDto, @CurrentUser('id') userId: string) {
    return this.activitiesService.create(dto, userId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật thông tin công việc' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateActivityDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.update(id, dto, userId);
  }

  @Patch(':id/move')
  @ApiOperation({ summary: 'Kéo thả công việc sang stage khác hoặc đổi vị trí (Dnd)' })
  move(
    @Param('id') id: string,
    @Body() dto: MoveActivityDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.move(id, dto, userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa công việc' })
  remove(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.remove(id, userId);
  }

  // --- Checklists / Subtasks ---
  @Post(':id/checklists')
  @ApiOperation({ summary: 'Thêm checklist mới cho task' })
  addChecklist(
    @Param('id') id: string,
    @Body() dto: CreateChecklistDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.addChecklist(id, dto, userId);
  }

  @Delete('checklists/:checklistId')
  @ApiOperation({ summary: 'Xóa checklist của task' })
  removeChecklist(
    @Param('checklistId') checklistId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.removeChecklist(checklistId, userId);
  }

  @Post('checklists/:checklistId/items')
  @ApiOperation({ summary: 'Thêm mục con vào checklist' })
  addChecklistItem(
    @Param('checklistId') checklistId: string,
    @Body() dto: CreateChecklistItemDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.addChecklistItem(checklistId, dto, userId);
  }

  @Patch('checklist-items/:itemId')
  @ApiOperation({ summary: 'Đánh dấu hoàn thành hoặc sửa nội dung checklist item' })
  updateChecklistItem(
    @Param('itemId') itemId: string,
    @Body() dto: UpdateChecklistItemDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.updateChecklistItem(itemId, dto, userId);
  }

  @Delete('checklist-items/:itemId')
  @ApiOperation({ summary: 'Xóa mục checklist item' })
  removeChecklistItem(
    @Param('itemId') itemId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.removeChecklistItem(itemId, userId);
  }

  // --- Comments ---
  @Post(':id/comments')
  @ApiOperation({ summary: 'Bình luận vào công việc' })
  addComment(
    @Param('id') id: string,
    @Body() dto: CreateCommentDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.addComment(id, dto, userId);
  }

  @Delete('comments/:commentId')
  @ApiOperation({ summary: 'Xóa bình luận' })
  removeComment(
    @Param('commentId') commentId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.removeComment(commentId, userId);
  }
}
