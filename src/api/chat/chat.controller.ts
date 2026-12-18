import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { ChatService } from './chat.service';
import {
  CreateWorkspaceMessageDto,
  ListWorkspaceMessagesQueryDto,
  TogglePinMessageDto,
} from './dto/chat.dto';

@ApiTags('Workspace Chat')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId/chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('messages')
  @ApiOperation({ summary: 'Lấy lịch sử tin nhắn chat chung của workspace' })
  listMessages(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
    @Query() query: ListWorkspaceMessagesQueryDto,
  ) {
    return this.chatService.listMessages(
      workspaceId,
      userId,
      query.cursor,
      query.limit,
      query.search,
      query.pinnedOnly,
    );
  }

  @Get('pinned')
  @ApiOperation({ summary: 'Lấy danh sách tin nhắn đang được ghim trong workspace' })
  listPinned(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.chatService.listPinnedMessages(workspaceId, userId);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Đếm số tin nhắn chưa đọc của người dùng trong workspace' })
  getUnreadCount(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.chatService.getUnreadCount(workspaceId, userId);
  }

  @Post('read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu đã đọc tất cả tin nhắn chat trong workspace' })
  markAsRead(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.chatService.markAsRead(workspaceId, userId);
  }

  @Post('messages')
  @ApiOperation({ summary: 'Gửi tin nhắn vào kênh chat chung của workspace' })
  sendMessage(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateWorkspaceMessageDto,
  ) {
    return this.chatService.sendMessage(workspaceId, userId, dto);
  }

  @Patch('messages/:messageId/pin')
  @ApiOperation({ summary: 'Ghim hoặc bỏ ghim tin nhắn (Owner/Admin)' })
  togglePin(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: TogglePinMessageDto,
  ) {
    return this.chatService.togglePinMessage(
      workspaceId,
      messageId,
      userId,
      dto?.isPinned,
    );
  }

  @Delete('messages/:messageId')
  @ApiOperation({ summary: 'Xóa tin nhắn trong kênh chat chung của workspace' })
  deleteMessage(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.chatService.deleteMessage(workspaceId, messageId, userId);
  }
}
