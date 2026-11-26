import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateChecklistDto {
  @ApiProperty({ description: 'Tên danh sách công việc phụ / checklist', example: 'Việc cần làm' })
  @IsString()
  @IsNotEmpty({ message: 'Tên checklist không được để trống' })
  name: string;
}

export class CreateChecklistItemDto {
  @ApiProperty({ description: 'Nội dung mục công việc', example: 'Cập nhật tài liệu API' })
  @IsString()
  @IsNotEmpty({ message: 'Nội dung không được để trống' })
  content: string;
}

export class UpdateChecklistItemDto {
  @ApiPropertyOptional({ description: 'Nội dung mục công việc' })
  @IsString()
  @IsOptional()
  content?: string;

  @ApiPropertyOptional({ description: 'Trạng thái hoàn thành' })
  @IsBoolean()
  @IsOptional()
  isDone?: boolean;
}
