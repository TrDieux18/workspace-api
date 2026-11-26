import { ApiPropertyOptional } from '@nestjs/swagger';
import { ActivityPriority, ActivityStatus, ActivityType } from '@prisma/client';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class UpdateActivityDto {
  @ApiPropertyOptional({ description: 'ID của stage mới' })
  @IsUUID('4')
  @IsOptional()
  stageId?: string;

  @ApiPropertyOptional({ description: 'Tên task/công việc' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({ description: 'Mô tả chi tiết' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: ActivityPriority })
  @IsEnum(ActivityPriority)
  @IsOptional()
  priority?: ActivityPriority;

  @ApiPropertyOptional({ enum: ActivityStatus })
  @IsEnum(ActivityStatus)
  @IsOptional()
  status?: ActivityStatus;

  @ApiPropertyOptional({ enum: ActivityType })
  @IsEnum(ActivityType)
  @IsOptional()
  type?: ActivityType;

  @ApiPropertyOptional({ description: 'Thời gian bắt đầu (ISO String)' })
  @IsDateString()
  @IsOptional()
  startTime?: string;

  @ApiPropertyOptional({ description: 'Hạn chót hoàn thành (Due Date - ISO String)' })
  @IsDateString()
  @IsOptional()
  endTime?: string;

  @ApiPropertyOptional({ description: 'Thời gian ước tính hoàn thành (phút)' })
  @IsInt()
  @IsOptional()
  estimateTime?: number;

  @ApiPropertyOptional({ description: 'Vị trí thứ tự sắp xếp trong cột' })
  @IsInt()
  @IsOptional()
  position?: number;

  @ApiPropertyOptional({ type: [String], description: 'Cập nhật danh sách ID người dùng được gán việc' })
  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  assigneeIds?: string[];
}
