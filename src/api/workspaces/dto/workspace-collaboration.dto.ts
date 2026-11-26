import { ApiProperty } from '@nestjs/swagger';
import { WorkspaceRole } from '@prisma/client';
import { IsIn, IsNotEmpty, IsUUID } from 'class-validator';

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: ['admin', 'member'], description: 'Vai trò mới trong workspace' })
  @IsIn([WorkspaceRole.admin, WorkspaceRole.member], {
    message: 'Vai trò chỉ có thể là admin hoặc member',
  })
  role: WorkspaceRole;
}

export class TransferOwnershipDto {
  @ApiProperty({ description: 'ID thành viên sẽ nhận quyền sở hữu workspace' })
  @IsUUID('4', { message: 'newOwnerId phải là UUID hợp lệ' })
  @IsNotEmpty({ message: 'newOwnerId không được để trống' })
  newOwnerId: string;
}
