import { ApiPropertyOptional } from '@nestjs/swagger';
import { StageGroupStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
} from 'class-validator';

export class UpdateStageDto {
  @ApiPropertyOptional({ description: 'Tên cột/trạng thái' })
  @IsString()
  @IsOptional()
  title?: string;

  @ApiPropertyOptional({ description: 'Mã màu HEX' })
  @IsString()
  @IsOptional()
  color?: string;

  @ApiPropertyOptional({ enum: StageGroupStatus })
  @IsEnum(StageGroupStatus)
  @IsOptional()
  stageGroup?: StageGroupStatus;

  @ApiPropertyOptional({ description: 'Vị trí thứ tự cột' })
  @IsInt()
  @IsOptional()
  position?: number;

  @ApiPropertyOptional({ description: 'Đánh dấu hoàn thành khi vào stage này' })
  @IsBoolean()
  @IsOptional()
  isCompleted?: boolean;
}
