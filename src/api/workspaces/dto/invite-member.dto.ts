import { ApiPropertyOptional } from '@nestjs/swagger';
import { WorkspaceRole } from '@prisma/client';
import { IsArray, IsEmail, IsEnum, IsOptional, IsUUID } from 'class-validator';

export class InviteMemberDto {
  @ApiPropertyOptional({ description: 'Email của thành viên cần mời', example: 'member@example.com' })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @IsOptional()
  email?: string;

  @ApiPropertyOptional({ type: [String], description: 'Danh sách ID người dùng cần mời' })
  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  userIds?: string[];

  @ApiPropertyOptional({ enum: WorkspaceRole, default: WorkspaceRole.member })
  @IsEnum(WorkspaceRole)
  @IsOptional()
  role?: WorkspaceRole;
}
