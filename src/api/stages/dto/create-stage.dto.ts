import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StageGroupStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class CreateStageDto {
  @ApiProperty({ description: 'ID của workspace', example: 'uuid-string' })
  @IsUUID('4', { message: 'workspaceId phải là UUID hợp lệ' })
  @IsNotEmpty({ message: 'workspaceId không được để trống' })
  workspaceId: string;

  @ApiProperty({ description: 'Tên cột/trạng thái', example: 'In Review' })
  @IsString()
  @IsNotEmpty({ message: 'Tên stage không được để trống' })
  title: string;

  @ApiPropertyOptional({ description: 'Mã màu HEX', example: '#3B82F6' })
  @IsString()
  @IsOptional()
  color?: string;

  @ApiPropertyOptional({ enum: StageGroupStatus, default: StageGroupStatus.active })
  @IsEnum(StageGroupStatus)
  @IsOptional()
  stageGroup?: StageGroupStatus;

  @ApiPropertyOptional({ description: 'Vị trí thứ tự cột' })
  @IsInt()
  @IsOptional()
  position?: number;

  @ApiPropertyOptional({ description: 'Đánh dấu hoàn thành khi vào stage này', default: false })
  @IsBoolean()
  @IsOptional()
  isCompleted?: boolean;
}
