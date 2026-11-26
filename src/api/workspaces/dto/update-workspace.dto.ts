import { ApiPropertyOptional } from '@nestjs/swagger';
import { WorkspaceVisibility } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateWorkspaceDto {
  @ApiPropertyOptional({ description: 'Tên không gian làm việc' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: 'Mô tả' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: WorkspaceVisibility })
  @IsEnum(WorkspaceVisibility)
  @IsOptional()
  visibility?: WorkspaceVisibility;

  @ApiPropertyOptional({ description: 'Avatar URL hoặc biểu tượng' })
  @IsString()
  @IsOptional()
  avatars?: string;
}
