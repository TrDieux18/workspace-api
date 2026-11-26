import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AssigneeRole,
  AssignmentStatus,
  ParticipantRole,
  ParticipantStatus,
  ReactionType,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateCategoryDto {
  @ApiProperty({ description: 'Tên danh mục hoạt động', example: 'Workshop' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ description: 'Mô tả danh mục' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  description?: string;
}

export class AssignUserDto {
  @ApiProperty({ description: 'ID người dùng được giao việc' })
  @IsUUID('4')
  @IsNotEmpty()
  userId: string;

  @ApiPropertyOptional({ enum: AssigneeRole, default: AssigneeRole.collaborator })
  @IsEnum(AssigneeRole)
  @IsOptional()
  role?: AssigneeRole;

  @ApiPropertyOptional({ enum: AssignmentStatus, default: AssignmentStatus.pending })
  @IsEnum(AssignmentStatus)
  @IsOptional()
  status?: AssignmentStatus;

  @ApiPropertyOptional({ description: 'Ghi chú giao việc' })
  @IsString()
  @IsOptional()
  note?: string;
}

export class UpdateAssigneeDto {
  @ApiPropertyOptional({ enum: AssigneeRole })
  @IsEnum(AssigneeRole)
  @IsOptional()
  role?: AssigneeRole;

  @ApiPropertyOptional({ enum: AssignmentStatus })
  @IsEnum(AssignmentStatus)
  @IsOptional()
  status?: AssignmentStatus;

  @ApiPropertyOptional({ description: 'Ghi chú giao việc' })
  @IsString()
  @IsOptional()
  note?: string;
}

export class ParticipantItemDto {
  @ApiProperty({ description: 'ID thành viên tham gia' })
  @IsUUID('4')
  @IsNotEmpty()
  userId: string;

  @ApiPropertyOptional({ enum: ParticipantRole, default: ParticipantRole.participant })
  @IsEnum(ParticipantRole)
  @IsOptional()
  role?: ParticipantRole;

  @ApiPropertyOptional({ enum: ParticipantStatus, default: ParticipantStatus.pending })
  @IsEnum(ParticipantStatus)
  @IsOptional()
  status?: ParticipantStatus;
}

export class UpdateParticipantsDto {
  @ApiProperty({ type: [ParticipantItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ParticipantItemDto)
  participants: ParticipantItemDto[];
}

export class FollowUsersDto {
  @ApiProperty({ type: [String], description: 'Danh sách user ID' })
  @IsArray()
  @IsUUID('4', { each: true })
  userIds: string[];
}

export class UpdateCommentDto {
  @ApiProperty({ description: 'Nội dung bình luận cập nhật' })
  @IsString()
  @IsNotEmpty()
  content: string;
}

export class ToggleReactionDto {
  @ApiProperty({ enum: ReactionType, default: ReactionType.like })
  @IsEnum(ReactionType)
  type: ReactionType;
}

export class ActivityLinkDto {
  @ApiPropertyOptional({ description: 'Tiêu đề liên kết' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  title?: string;

  @ApiProperty({ description: 'Đường dẫn URL' })
  @IsUrl({ require_protocol: true }, { message: 'URL phải có giao thức http:// hoặc https://' })
  @IsNotEmpty()
  url: string;

  @ApiPropertyOptional({ description: 'Mô tả liên kết' })
  @IsString()
  @IsOptional()
  description?: string;
}

export class CreateActivityFeedbackDto {
  @ApiProperty({ description: 'Nội dung phản hồi nội bộ' })
  @IsString()
  @IsNotEmpty()
  content: string;
}

export class CreateEventFeedbackDto {
  @ApiProperty({ description: 'Email người đánh giá' })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({ description: 'Họ và tên' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fullName: string;

  @ApiProperty({ description: 'Mã số sinh viên / nhân sự' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  studentId: string;

  @ApiPropertyOptional({ description: 'Số điện thoại' })
  @IsString()
  @IsOptional()
  @MaxLength(20)
  numPhone?: string;

  @ApiProperty({ description: 'Điểm đánh giá (0.5 - 5)', minimum: 0.5, maximum: 5 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(5)
  rating: number;

  @ApiPropertyOptional({ description: 'Nhận xét chi tiết' })
  @IsString()
  @IsOptional()
  comments?: string;

  @ApiPropertyOptional({ description: 'Ảnh đính kèm URL' })
  @IsString()
  @IsOptional()
  image?: string;
}

export class QueryActivityLogDto {
  @ApiPropertyOptional({ description: 'Lọc theo loại hành động' })
  @IsString()
  @IsOptional()
  action?: string;

  @ApiPropertyOptional({ description: 'Số bản ghi tối đa', default: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  @IsOptional()
  limit?: number;
}
