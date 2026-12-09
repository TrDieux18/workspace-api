import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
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
    );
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
