import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { PresenceHeartbeatDto } from './dto/presence.dto';
import { PresenceService } from './presence.service';

@ApiTags('Presence')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('presence')
export class PresenceController {
  constructor(private readonly presenceService: PresenceService) {}

  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Gia hạn trạng thái online trong workspace (Ping-Heart)' })
  heartbeat(
    @Body() dto: PresenceHeartbeatDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.presenceService.heartbeat(dto.workspaceId, userId);
  }

  @Post('offline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu người dùng ngoại tuyến ngay lập tức' })
  markOffline(
    @Body() dto: PresenceHeartbeatDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.presenceService.markOffline(dto.workspaceId, userId);
  }

  @Get('workspace/:workspaceId')
  @ApiOperation({ summary: 'Lấy danh sách thành viên đang online trong workspace' })
  getWorkspacePresence(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.presenceService.getWorkspacePresence(workspaceId, userId);
  }
}
