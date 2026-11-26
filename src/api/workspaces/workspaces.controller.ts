import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { Public } from '@/decorators/public.decorator';
import type { UploadedBinaryFile } from '@/cloudinary/cloudinary.service';
import { WorkspacesService } from './workspaces.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { UpdateViewSettingsDto } from './dto/update-view-settings.dto';
import {
  TransferOwnershipDto,
  UpdateMemberRoleDto,
} from './dto/workspace-collaboration.dto';

@ApiTags('Workspaces')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Get('invitations')
  @ApiOperation({ summary: 'Danh sách lời mời vào workspace của người dùng hiện tại' })
  getMyInvitations(@CurrentUser('id') userId: string) {
    return this.workspacesService.getMyInvitations(userId);
  }

  @Public()
  @Get('invite-info/:token')
  @ApiOperation({ summary: 'Xem thông tin workspace công khai từ token hoặc inviteCode' })
  getInviteInfo(@Param('token') token: string) {
    return this.workspacesService.getInviteInfo(token);
  }

  @Post('verify-invite/:token')
  @ApiOperation({ summary: 'Xác thực token mời hoặc mã mời để tham gia workspace' })
  verifyInviteToken(
    @Param('token') token: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.verifyInviteToken(token, userId);
  }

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

  @Patch(':id/avatar')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Cập nhật ảnh đại diện workspace qua Cloudinary' })
  updateAvatar(
    @Param('id') id: string,
    @UploadedFile() file: UploadedBinaryFile | undefined,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.updateAvatar(id, file, userId);
  }

  @Post(':id/regenerate-invite-code')
  @ApiOperation({ summary: 'Tạo lại mã mời nhanh của workspace' })
  regenerateInviteCode(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.regenerateInviteCode(id, userId);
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

  @Get(':id/members/me')
  @ApiOperation({ summary: 'Lấy thông tin thành viên hiện tại trong workspace' })
  getCurrentMemberInfo(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.getCurrentMemberInfo(id, userId);
  }

  @Post(':id/members')
  @ApiOperation({ summary: 'Thêm trực tiếp thành viên vào workspace qua email' })
  inviteMember(
    @Param('id') id: string,
    @Body() dto: InviteMemberDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.inviteMember(id, dto, userId);
  }

  @Patch(':id/members/:userId/role')
  @ApiOperation({ summary: 'Cập nhật vai trò thành viên trong workspace' })
  updateMemberRole(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @Body() dto: UpdateMemberRoleDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.updateMemberRole(id, targetUserId, dto, userId);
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

  @Post(':id/invite')
  @ApiOperation({ summary: 'Gửi lời mời tham gia workspace qua email (Resend) & thông báo' })
  invite(
    @Param('id') id: string,
    @Body() dto: InviteMemberDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.invite(id, dto, userId);
  }

  @Get(':id/invitations')
  @ApiOperation({ summary: 'Danh sách lời mời đang chờ trong workspace' })
  listPendingInvitations(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.listPendingInvitations(id, userId);
  }

  @Delete(':id/invitations/:userId')
  @ApiOperation({ summary: 'Thu hồi lời mời tham gia workspace' })
  revokeInvitation(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.revokeInvitation(id, targetUserId, userId);
  }

  @Post(':id/accept-invitation')
  @ApiOperation({ summary: 'Chấp nhận lời mời tham gia workspace' })
  acceptInvitation(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.acceptInvitation(id, userId);
  }

  @Post(':id/reject-invitation')
  @ApiOperation({ summary: 'Từ chối lời mời tham gia workspace' })
  rejectInvitation(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.rejectInvitation(id, userId);
  }

  @Post(':id/request-join')
  @ApiOperation({ summary: 'Gửi yêu cầu tham gia workspace' })
  requestJoin(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.requestJoin(id, userId);
  }

  @Get(':id/join-requests')
  @ApiOperation({ summary: 'Danh sách yêu cầu tham gia workspace đang chờ duyệt' })
  listJoinRequests(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.listJoinRequests(id, userId);
  }

  @Post(':id/join-requests/:userId/accept')
  @ApiOperation({ summary: 'Duyệt yêu cầu tham gia workspace' })
  acceptJoinRequest(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.acceptJoinRequest(id, targetUserId, userId);
  }

  @Post(':id/join-requests/:userId/reject')
  @ApiOperation({ summary: 'Từ chối yêu cầu tham gia workspace' })
  rejectJoinRequest(
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.rejectJoinRequest(id, targetUserId, userId);
  }

  @Patch(':id/transfer-ownership')
  @ApiOperation({ summary: 'Chuyển quyền sở hữu workspace cho thành viên khác' })
  transferOwnership(
    @Param('id') id: string,
    @Body() dto: TransferOwnershipDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.workspacesService.transferOwnership(id, dto.newOwnerId, userId);
  }

  @Post(':id/leave')
  @ApiOperation({ summary: 'Rời khỏi workspace' })
  leaveWorkspace(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.workspacesService.leaveWorkspace(id, userId);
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
