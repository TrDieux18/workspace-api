import { ApiPropertyOptional } from '@nestjs/swagger';
import { ActivityPriority, ActivityStatus, ActivityType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';

export type ActivityQueryType =
  | 'all'
  | 'assigned_to_me'
  | 'overdue'
  | 'today'
  | 'completed'
  | 'in_progress'
  | 'todo';

export class QueryActivityDto {
  @ApiPropertyOptional({ description: 'ID của workspace', example: 'uuid-string' })
  @IsUUID('4', { message: 'workspaceId phải là UUID hợp lệ' })
  @IsOptional()
  workspaceId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo stageId' })
  @IsUUID('4')
  @IsOptional()
  stageId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo danh mục' })
  @IsUUID('4')
  @IsOptional()
  categoryId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo học kỳ' })
  @IsUUID('4')
  @IsOptional()
  semesterId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo task cha' })
  @IsUUID('4')
  @IsOptional()
  parentId?: string;

  @ApiPropertyOptional({
    description: 'Kiểu bộ lọc nhanh: all, assigned_to_me, overdue, today, completed, in_progress, todo',
  })
  @IsString()
  @IsOptional()
  queryType?: ActivityQueryType;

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

  @ApiPropertyOptional({ description: 'Bao gồm sub-tasks hay chỉ lấy top-level' })
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  @IsOptional()
  includeSubTasks?: boolean;

  @ApiPropertyOptional({ description: 'Từ khóa tìm kiếm theo tên hoặc mô tả' })
  @IsString()
  @IsOptional()
  search?: string;
}
