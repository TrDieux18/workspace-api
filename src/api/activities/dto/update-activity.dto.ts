import { ApiPropertyOptional } from '@nestjs/swagger';
import { ActivityPriority, ActivityStatus, ActivityType } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class UpdateActivityDto {
  @ApiPropertyOptional({ description: 'ID của stage mới' })
  @IsUUID('4')
  @IsOptional()
  stageId?: string;

  @ApiPropertyOptional({ description: 'ID danh mục hoạt động' })
  @IsUUID('4')
  @IsOptional()
  categoryId?: string | null;

  @ApiPropertyOptional({ description: 'ID học kỳ' })
  @IsUUID('4')
  @IsOptional()
  semesterId?: string | null;

  @ApiPropertyOptional({ description: 'ID công việc cha' })
  @IsUUID('4')
  @IsOptional()
  parentId?: string | null;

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
  startTime?: string | null;

  @ApiPropertyOptional({ description: 'Hạn chót hoàn thành (Due Date - ISO String)' })
  @IsDateString()
  @IsOptional()
  endTime?: string | null;

  @ApiPropertyOptional({ description: 'Địa điểm tổ chức' })
  @IsString()
  @IsOptional()
  location?: string | null;

  @ApiPropertyOptional({ description: 'Link trực tuyến' })
  @IsString()
  @IsOptional()
  onlineLink?: string | null;

  @ApiPropertyOptional({ description: 'Bắt buộc tham gia' })
  @IsBoolean()
  @IsOptional()
  mandatory?: boolean;

  @ApiPropertyOptional({ description: 'Thời gian ước tính hoàn thành (phút)' })
  @IsInt()
  @Min(0)
  @IsOptional()
  estimateTime?: number | null;

  @ApiPropertyOptional({ description: 'Vị trí thứ tự sắp xếp trong cột' })
  @IsInt()
  @IsOptional()
  position?: number;

  @ApiPropertyOptional({ description: 'Số lượng giảng viên' })
  @IsInt()
  @Min(0)
  @IsOptional()
  instructorCount?: number | null;

  @ApiPropertyOptional({ description: 'Số lượng sinh viên' })
  @IsInt()
  @Min(0)
  @IsOptional()
  studentCount?: number | null;

  @ApiPropertyOptional({ type: [String], description: 'Cập nhật danh sách ID người dùng được gán việc' })
  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  assigneeIds?: string[];
}
