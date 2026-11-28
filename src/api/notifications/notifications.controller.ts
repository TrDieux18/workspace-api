import {
  Body,
  Controller,
  Delete,
  Get,
  type MessageEvent,
  Param,
  Patch,
  Post,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Observable } from 'rxjs';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { Roles } from '@/decorators/roles.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import {
  CreateReminderDto,
  UpdateNotificationPreferencesDto,
} from './dto/notification.dto';
import { NotificationsService } from './notifications.service';
import { RealtimeEventsService } from './realtime-events.service';

@ApiTags('Notifications')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly realtimeEvents: RealtimeEventsService,
    private readonly workspaceAccess: WorkspaceAccessService,
  ) {}

  @Sse('stream')
  @ApiOperation({
    summary: 'Luồng sự kiện thời gian thực (SSE) cho thông báo & workspace',
  })
  @ApiQuery({ name: 'workspaceId', required: false, type: String })
  async stream(
    @CurrentUser('id') userId: string,
    @Query('workspaceId') workspaceId?: string,
  ): Promise<Observable<MessageEvent>> {
    let verifiedWorkspaceId: string | undefined;
    if (workspaceId) {
      await this.workspaceAccess.verifyAccess(workspaceId, userId);
      verifiedWorkspaceId = workspaceId;
    }
    return this.realtimeEvents.subscribeUser(userId, verifiedWorkspaceId);
  }

  @Get()
  @ApiOperation({
    summary: 'Lấy danh sách thông báo của người dùng kèm số lượng chưa đọc',
  })
  @ApiQuery({ name: 'isRead', required: false, type: Boolean })
  findAll(
    @CurrentUser('id') userId: string,
    @Query('isRead') isRead?: string,
  ) {
    const isReadBool = isRead !== undefined ? isRead === 'true' : undefined;
    return this.notificationsService.findAll(userId, isReadBool);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Lấy tùy chọn nhận thông báo & email cá nhân' })
  getPreferences(@CurrentUser('id') userId: string) {
    return this.notificationsService.getPreferences(userId);
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Cập nhật tùy chọn nhận thông báo & email cá nhân' })
  updatePreferences(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notificationsService.updatePreferences(userId, dto);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Đánh dấu tất cả thông báo đã đọc' })
  markAllAsRead(@CurrentUser('id') userId: string) {
    return this.notificationsService.markAllAsRead(userId);
  }

  @Patch('clear-all')
  @ApiOperation({ summary: 'Xóa toàn bộ thông báo trong hộp thư' })
  clearAll(@CurrentUser('id') userId: string) {
    return this.notificationsService.clearAll(userId);
  }

  @Post('reminder')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.CNBM, UserRole.TM)
  @ApiOperation({ summary: 'Gửi nhắc nhở tới thành viên kèm thông báo Email' })
  sendReminder(
    @Body() dto: CreateReminderDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationsService.sendReminder(dto, userId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Đánh dấu một thông báo đã đọc' })
  markAsRead(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationsService.markAsRead(id, userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa thông báo' })
  remove(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.notificationsService.remove(id, userId);
  }
}
