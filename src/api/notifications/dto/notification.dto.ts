import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationPreferenceType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class PreferenceItemDto {
  @ApiProperty({ enum: NotificationPreferenceType })
  @IsEnum(NotificationPreferenceType)
  type: NotificationPreferenceType;

  @ApiProperty({ description: 'Bật/tắt nhận thông báo và email cho loại này' })
  @IsBoolean()
  enabled: boolean;
}

export class UpdateNotificationPreferencesDto {
  @ApiProperty({ type: [PreferenceItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PreferenceItemDto)
  preferences: PreferenceItemDto[];
}

export class CreateReminderDto {
  @ApiProperty({ type: [String], description: 'Danh sách ID người nhận nhắc nhở' })
  @IsArray()
  @ArrayNotEmpty({ message: 'Vui lòng chọn ít nhất 1 người nhận' })
  @IsUUID('4', { each: true })
  userIds: string[];

  @ApiProperty({ description: 'Tiêu đề nhắc nhở', example: 'Nhắc nhở hoàn thành công việc' })
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề không được để trống' })
  @MaxLength(255)
  title: string;

  @ApiProperty({ description: 'Nội dung lời nhắc' })
  @IsString()
  @IsNotEmpty({ message: 'Nội dung không được để trống' })
  message: string;

  @ApiPropertyOptional({ description: 'ID công việc liên quan (tùy chọn)' })
  @IsUUID('4')
  @IsOptional()
  activityId?: string;

  @ApiPropertyOptional({ description: 'Gửi kèm email qua Resend', default: true })
  @IsBoolean()
  @IsOptional()
  sendEmail?: boolean;
}
