import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ActivityPriority, ActivityStatus, ActivityType } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class QueryActivityDto {
  @ApiProperty({ description: 'ID của workspace', example: 'uuid-string' })
  @IsUUID('4', { message: 'workspaceId phải là UUID hợp lệ' })
  @IsNotEmpty({ message: 'workspaceId không được để trống' })
  workspaceId: string;

  @ApiPropertyOptional({ description: 'Lọc theo stageId' })
  @IsUUID('4')
  @IsOptional()
  stageId?: string;

  @ApiPropertyOptional({ enum: ActivityStatus })
  @IsEnum(ActivityStatus)
  @IsOptional()
  status?: ActivityStatus;

  @ApiPropertyOptional({ enum: ActivityPriority })
  @IsEnum(ActivityPriority)
  @IsOptional()
  priority?: ActivityPriority;

  @ApiPropertyOptional({ enum: ActivityType })
  @IsEnum(ActivityType)
  @IsOptional()
  type?: ActivityType;

  @ApiPropertyOptional({ description: 'Lọc theo người được giao việc' })
  @IsUUID('4')
  @IsOptional()
  assigneeId?: string;

  @ApiPropertyOptional({ description: 'Từ khóa tìm kiếm theo tên hoặc mô tả' })
  @IsString()
  @IsOptional()
  search?: string;
}
