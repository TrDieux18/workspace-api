import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { WorkspacesService } from './workspaces.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { UpdateViewSettingsDto } from './dto/update-view-settings.dto';

@ApiTags('Workspaces')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Post()
  @ApiOperation({ summary: 'Tạo không gian làm việc mới (tự động sinh default stages & view settings)' })
  create(@Body() dto: CreateWorkspaceDto, @CurrentUser('id') userId: string) {
    return this.workspacesService.create(dto, userId);
  }

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các workspace của người dùng' })
  findAll(@CurrentUser('id') userId: string) {
    return this.workspacesService.findAll(userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Lấy chi tiết workspace theo ID kèm stages, view settings và members' })
  findOne(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.findOne(id, userId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật thông tin workspace' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateWorkspaceDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.update(id, dto, userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa workspace (chỉ Owner)' })
  remove(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.remove(id, userId);
  }

  @Get(':id/members')
  @ApiOperation({ summary: 'Lấy danh sách thành viên workspace' })
  getMembers(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.getMembers(id, userId);
  }

  @Post(':id/members')
  @ApiOperation({ summary: 'Mời thành viên vào workspace qua email' })
  inviteMember(
    @Param('id') id: string,
    @Body() dto: InviteMemberDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.inviteMember(id, dto, userId);
  }

  @Delete(':id/members/:memberId')
  @ApiOperation({ summary: 'Xóa thành viên khỏi workspace' })
  removeMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.removeMember(id, memberId, userId);
  }

  @Patch(':id/view-settings')
  @ApiOperation({ summary: 'Cập nhật cấu hình hiển thị của workspace' })
  updateViewSettings(
    @Param('id') id: string,
    @Body() dto: UpdateViewSettingsDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.updateViewSettings(id, dto, userId);
  }
}
