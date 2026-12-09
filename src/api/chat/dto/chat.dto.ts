import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateWorkspaceMessageDto {
  @ApiProperty({ description: 'Nội dung tin nhắn (tối đa 2000 ký tự)' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string;
}

export class ListWorkspaceMessagesQueryDto {
  @ApiPropertyOptional({ description: 'Cursor ID tin nhắn cũ nhất hiện tại' })
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @ApiPropertyOptional({ description: 'Số lượng tin nhắn mỗi trang (1-100)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
