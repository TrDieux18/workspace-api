import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';

export class UpdateViewSettingsDto {
  @ApiPropertyOptional({ description: 'Kích thước thẻ Kanban (small, medium, large)' })
  @IsString()
  @IsOptional()
  cardSize?: string;

  @ApiPropertyOptional({ description: 'Xếp chồng các trường' })
  @IsBoolean()
  @IsOptional()
  stackFields?: boolean;

  @ApiPropertyOptional({ description: 'Hiển thị trường rỗng' })
  @IsBoolean()
  @IsOptional()
  showEmptyFields?: boolean;

  @ApiPropertyOptional({ description: 'Giới hạn số assignee hiển thị' })
  @IsInt()
  @IsOptional()
  maxVisibleAssignees?: number;

  @ApiPropertyOptional({ description: 'Cấu hình các trường hiển thị (JSON)' })
  @IsOptional()
  fields?: any;
}
