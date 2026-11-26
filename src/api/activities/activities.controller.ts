import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { Roles } from '@/decorators/roles.decorator';
import { Public } from '@/decorators/public.decorator';
import { CurrentUser } from '@/decorators/current-user.decorator';
import type { UploadedBinaryFile } from '@/cloudinary/cloudinary.service';
import { ActivitiesService } from './activities.service';
import { ActivityExtrasService } from './activity-extras.service';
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
import {
  ActivityLinkDto,
  AssignUserDto,
  CreateActivityFeedbackDto,
  CreateCategoryDto,
  CreateEventFeedbackDto,
  FollowUsersDto,
  QueryActivityLogDto,
  ToggleReactionDto,
  UpdateAssigneeDto,
  UpdateCommentDto,
  UpdateParticipantsDto,
} from './dto/activity-extras.dto';

@ApiTags('Activities (Tasks)')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('activities')
export class ActivitiesController {
  constructor(
    private readonly activitiesService: ActivitiesService,
    private readonly activityExtrasService: ActivityExtrasService,
  ) {}

  // --- Static & Public Routes (MUST precede :id routes) ---

  @Get('category')
  @ApiOperation({ summary: 'Lấy danh sách danh mục hoạt động' })
  getCategories() {
    return this.activitiesService.getCategories();
  }

  @Post('category')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Tạo mới danh mục hoạt động' })
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.activitiesService.createCategory(dto);
  }

  @Get('filter')
  @ApiOperation({ summary: 'Lọc nâng cao danh sách activities (theo queryType, kỳ học, danh mục...)' })
  filter(@Query() query: QueryActivityDto, @CurrentUser('id') userId: string) {
    return this.activitiesService.findAll(query, userId);
  }

  @Get('me/follows')
  @ApiOperation({ summary: 'Danh sách công việc bản thân đang theo dõi' })
  getMyFollowedActivities(@CurrentUser('id') userId: string) {
    return this.activitiesService.getMyFollowedActivities(userId);
  }

  @Public()
  @Get('public/:id')
  @ApiOperation({ summary: 'Xem thông tin sự kiện công khai để gửi feedback' })
  getPublicEventInfo(@Param('id') id: string) {
    return this.activityExtrasService.getPublicEventInfo(id);
  }

  @Get('event-feedback/:feedbackId')
  @ApiOperation({ summary: 'Lấy chi tiết một đánh giá sự kiện' })
  getEventFeedbackById(
    @Param('feedbackId') feedbackId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.getEventFeedbackById(feedbackId, userId);
  }

  // --- Core Activity CRUD ---

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các task trong workspace (có filter)' })
  findAll(@Query() query: QueryActivityDto, @CurrentUser('id') userId: string) {
    return this.activitiesService.findAll(query, userId);
  }

  @Post()
  @ApiOperation({ summary: 'Tạo công việc mới (hỗ trợ sub-task, category, semester, event)' })
  create(@Body() dto: CreateActivityDto, @CurrentUser('id') userId: string) {
    return this.activitiesService.create(dto, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Lấy chi tiết task kèm checklists, comments, subTasks, links, files, feedback & logs' })
  findOne(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.findOne(id, userId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật thông tin công việc / sự kiện' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateActivityDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.update(id, dto, userId);
  }

  @Patch(':id/move')
  @ApiOperation({ summary: 'Kéo thả công việc sang stage khác hoặc đổi vị trí (DnD)' })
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

  @Get(':id/sub-activities')
  @ApiOperation({ summary: 'Lấy danh sách sub-task của công việc' })
  getSubActivities(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.getSubActivities(id, userId);
  }

  @Get(':id/progress')
  @ApiOperation({ summary: 'Tính tiến độ hoàn thành sub-task & checklist của công việc' })
  getProgress(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.getProgress(id, userId);
  }

  @Get(':id/logs')
  @ApiOperation({ summary: 'Lấy lịch sử thay đổi của công việc' })
  getLogs(
    @Param('id') id: string,
    @Query() query: QueryActivityLogDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.getLogs(id, query, userId);
  }

  // --- Assignees, Participants & Follows ---

  @Get(':id/assignees')
  @ApiOperation({ summary: 'Lấy danh sách người thực hiện của công việc' })
  getAssignees(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.getAssignees(id, userId);
  }

  @Patch(':id/assignees')
  @ApiOperation({ summary: 'Gán hoặc cập nhật người thực hiện vào công việc' })
  assignUser(
    @Param('id') id: string,
    @Body() dto: AssignUserDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.assignUser(id, dto, userId);
  }

  @Patch(':id/assignees/:userId')
  @ApiOperation({ summary: 'Cập nhật vai trò / trạng thái người thực hiện' })
  updateAssignee(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @Body() dto: UpdateAssigneeDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.updateAssignee(id, targetUserId, dto, userId);
  }

  @Delete(':id/assignees/:userId')
  @ApiOperation({ summary: 'Gỡ người thực hiện khỏi công việc' })
  removeAssignee(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.removeAssignee(id, targetUserId, userId);
  }

  @Get(':id/participants')
  @ApiOperation({ summary: 'Lấy danh sách người tham gia sự kiện / hoạt động' })
  getParticipants(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.getParticipants(id, userId);
  }

  @Patch(':id/participants')
  @ApiOperation({ summary: 'Cập nhật danh sách người tham gia sự kiện / hoạt động' })
  updateParticipants(
    @Param('id') id: string,
    @Body() dto: UpdateParticipantsDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.updateParticipants(id, dto, userId);
  }

  @Get(':id/follows')
  @ApiOperation({ summary: 'Lấy danh sách người đang theo dõi công việc' })
  getFollowers(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activitiesService.getFollowers(id, userId);
  }

  @Post(':id/follow/batch')
  @ApiOperation({ summary: 'Theo dõi công việc hàng loạt' })
  batchFollow(
    @Param('id') id: string,
    @Body() dto: FollowUsersDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.batchFollow(id, dto.userIds, userId);
  }

  @Post(':id/unfollow/batch')
  @ApiOperation({ summary: 'Bỏ theo dõi công việc hàng loạt' })
  batchUnfollow(
    @Param('id') id: string,
    @Body() dto: FollowUsersDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.batchUnfollow(id, dto.userIds, userId);
  }

  // --- Semester Binding ---

  @Patch(':id/semester/:semesterId')
  @ApiOperation({ summary: 'Gắn công việc / sự kiện vào học kỳ' })
  linkSemester(
    @Param('id') id: string,
    @Param('semesterId') semesterId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.linkSemester(id, semesterId, userId);
  }

  @Delete(':id/semester/:semesterId')
  @ApiOperation({ summary: 'Gỡ liên kết học kỳ khỏi công việc' })
  unlinkSemester(
    @Param('id') id: string,
    @Param('semesterId') semesterId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.unlinkSemester(id, semesterId, userId);
  }

  // --- Checklists ---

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

  // --- Comments, Replies & Reactions ---

  @Get(':id/comments')
  @ApiOperation({ summary: 'Lấy danh sách bình luận và phản hồi của công việc' })
  getComments(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activityExtrasService.getComments(id, userId);
  }

  @Post(':id/comments')
  @ApiOperation({ summary: 'Bình luận hoặc trả lời bình luận trong công việc' })
  addComment(
    @Param('id') id: string,
    @Body() dto: CreateCommentDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.addComment(id, dto, userId);
  }

  @Get(':id/comments/:commentId/replies')
  @ApiOperation({ summary: 'Lấy danh sách trả lời của một bình luận' })
  getCommentReplies(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.getCommentReplies(id, commentId, userId);
  }

  @Patch(':id/comments/:commentId')
  @ApiOperation({ summary: 'Chỉnh sửa bình luận' })
  updateComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() dto: UpdateCommentDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.updateComment(id, commentId, dto, userId);
  }

  @Delete(':id/comments/:commentId')
  @ApiOperation({ summary: 'Xóa bình luận theo activity và commentId' })
  deleteActivityComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.deleteComment(id, commentId, userId);
  }

  @Post(':id/comments/:commentId/reactions')
  @ApiOperation({ summary: 'Thả hoặc gỡ biểu cảm trên bình luận' })
  toggleReaction(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() dto: ToggleReactionDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.toggleReaction(id, commentId, dto, userId);
  }

  @Delete('comments/:commentId')
  @ApiOperation({ summary: 'Xóa bình luận' })
  removeComment(
    @Param('commentId') commentId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activitiesService.removeComment(commentId, userId);
  }

  // --- Links & Files ---

  @Get(':id/links')
  @ApiOperation({ summary: 'Lấy danh sách liên kết đính kèm của công việc' })
  getLinks(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activityExtrasService.getLinks(id, userId);
  }

  @Post(':id/links')
  @ApiOperation({ summary: 'Gắn liên kết vào công việc kèm preview metadata' })
  addLink(
    @Param('id') id: string,
    @Body() dto: ActivityLinkDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.addLink(id, dto, userId);
  }

  @Patch(':id/links/:linkId')
  @ApiOperation({ summary: 'Cập nhật liên kết đính kèm' })
  updateLink(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @Body() dto: ActivityLinkDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.updateLink(id, linkId, dto, userId);
  }

  @Delete(':id/links/:linkId')
  @ApiOperation({ summary: 'Xóa liên kết khỏi công việc' })
  removeLink(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.removeLink(id, linkId, userId);
  }

  @Get(':id/files')
  @ApiOperation({ summary: 'Lấy danh sách tệp đính kèm của công việc' })
  getFiles(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activityExtrasService.getFiles(id, userId);
  }

  @Post(':id/files')
  @UseInterceptors(FilesInterceptor('files', 10))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload nhiều tệp đính kèm lên Cloudinary cho công việc' })
  uploadFiles(
    @Param('id') id: string,
    @UploadedFiles() files: UploadedBinaryFile[],
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.uploadFiles(id, files || [], userId);
  }

  @Delete(':id/files/:fileId')
  @ApiOperation({ summary: 'Gỡ tệp đính kèm khỏi công việc' })
  removeFile(
    @Param('id') id: string,
    @Param('fileId') fileId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.removeFile(id, fileId, userId);
  }

  // --- Feedback & Public Event Feedback ---

  @Get(':id/feedback')
  @ApiOperation({ summary: 'Lấy phản hồi nội bộ của công việc' })
  getFeedbacks(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activityExtrasService.getFeedbacks(id, userId);
  }

  @Post(':id/feedback')
  @ApiOperation({ summary: 'Gửi phản hồi nội bộ cho công việc' })
  createFeedback(
    @Param('id') id: string,
    @Body() dto: CreateActivityFeedbackDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.createFeedback(id, dto, userId);
  }

  @Public()
  @Post(':id/event-feedback')
  @ApiOperation({ summary: 'Gửi đánh giá công khai cho sự kiện (không cần đăng nhập)' })
  createEventFeedback(
    @Param('id') id: string,
    @Body() dto: CreateEventFeedbackDto,
  ) {
    return this.activityExtrasService.createEventFeedback(id, dto);
  }

  @Get(':id/event-feedbacks')
  @ApiOperation({ summary: 'Lấy danh sách đánh giá sự kiện' })
  getEventFeedbacks(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.activityExtrasService.getEventFeedbacks(id, userId);
  }

  @Get(':id/event-feedback-stats')
  @ApiOperation({ summary: 'Thống kê điểm đánh giá sự kiện' })
  getEventFeedbackStats(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.activityExtrasService.getEventFeedbackStats(id, userId);
  }
}
