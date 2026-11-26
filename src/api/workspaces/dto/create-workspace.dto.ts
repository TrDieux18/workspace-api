import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WorkspaceVisibility } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateWorkspaceDto {
  @ApiProperty({ description: 'Tên không gian làm việc', example: 'Dự án Marketing Q4' })
  @IsString()
  @IsNotEmpty({ message: 'Tên workspace không được để trống' })
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({ description: 'Mô tả', example: 'Quản lý toàn bộ task chiến dịch marketing' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: WorkspaceVisibility, default: WorkspaceVisibility.private })
  @IsEnum(WorkspaceVisibility)
  @IsOptional()
  visibility?: WorkspaceVisibility;

  @ApiPropertyOptional({ description: 'Avatar URL hoặc biểu tượng' })
  @IsString()
  @IsOptional()
  avatars?: string;
}
