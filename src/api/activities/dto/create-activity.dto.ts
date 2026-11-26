import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ActivityPriority, ActivityStatus, ActivityType } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateActivityDto {
  @ApiProperty({ description: 'ID của workspace', example: 'uuid-string' })
  @IsUUID('4', { message: 'workspaceId phải là UUID hợp lệ' })
  @IsNotEmpty({ message: 'workspaceId không được để trống' })
  workspaceId: string;

  @ApiPropertyOptional({ description: 'ID của stage (cột quy trình)' })
  @IsUUID('4')
  @IsOptional()
  stageId?: string;

  @ApiPropertyOptional({ description: 'ID danh mục hoạt động' })
  @IsUUID('4')
  @IsOptional()
  categoryId?: string;

  @ApiPropertyOptional({ description: 'ID học kỳ' })
  @IsUUID('4')
  @IsOptional()
  semesterId?: string;

  @ApiPropertyOptional({ description: 'ID công việc cha (nếu là sub-task)' })
  @IsUUID('4')
  @IsOptional()
  parentId?: string;

  @ApiProperty({ description: 'Tên task/công việc', example: 'Thiết kế giao diện Kanban' })
  @IsString()
  @IsNotEmpty({ message: 'Tên công việc không được để trống' })
  name: string;

  @ApiPropertyOptional({ description: 'Mô tả chi tiết' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: ActivityPriority, default: ActivityPriority.medium })
  @IsEnum(ActivityPriority)
  @IsOptional()
  priority?: ActivityPriority;

  @ApiPropertyOptional({ enum: ActivityStatus, default: ActivityStatus.new })
  @IsEnum(ActivityStatus)
  @IsOptional()
  status?: ActivityStatus;

  @ApiPropertyOptional({ enum: ActivityType, default: ActivityType.task })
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

  @ApiPropertyOptional({ description: 'Địa điểm tổ chức (cho event)' })
  @IsString()
  @IsOptional()
  location?: string;

  @ApiPropertyOptional({ description: 'Link tham gia trực tuyến' })
  @IsString()
  @IsOptional()
  onlineLink?: string;

  @ApiPropertyOptional({ description: 'Bắt buộc tham gia hay không' })
  @IsBoolean()
  @IsOptional()
  mandatory?: boolean;

  @ApiPropertyOptional({ description: 'Thời gian ước tính hoàn thành (phút)' })
  @IsInt()
  @Min(0)
  @IsOptional()
  estimateTime?: number;

  @ApiPropertyOptional({ description: 'Vị trí thứ tự sắp xếp trong cột' })
  @IsInt()
  @IsOptional()
  position?: number;

  @ApiPropertyOptional({ description: 'Số lượng giảng viên tham gia' })
  @IsInt()
  @Min(0)
  @IsOptional()
  instructorCount?: number;

  @ApiPropertyOptional({ description: 'Số lượng sinh viên tham gia' })
  @IsInt()
  @Min(0)
  @IsOptional()
  studentCount?: number;

  @ApiPropertyOptional({ type: [String], description: 'Danh sách ID người dùng được gán việc' })
  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  assigneeIds?: string[];
}
