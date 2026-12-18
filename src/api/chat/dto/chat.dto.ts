import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ChatAttachmentDto {
  @ApiProperty({ description: 'Đường dẫn ảnh đã upload lên Cloudinary' })
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  url!: string;

  @ApiPropertyOptional({ description: 'Tên tệp gốc' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: 'MIME type của ảnh' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  mimeType?: string;

  @ApiPropertyOptional({ description: 'Kích thước tệp (bytes)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  size?: number;
}

export class CreateWorkspaceMessageDto {
  @ApiPropertyOptional({ description: 'Nội dung tin nhắn (tối đa 2000 ký tự)' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  content?: string;

  @ApiPropertyOptional({
    description: 'Danh sách ảnh đính kèm (tối đa 5 ảnh)',
    type: [ChatAttachmentDto],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => ChatAttachmentDto)
  attachments?: ChatAttachmentDto[];

  @ApiPropertyOptional({
    description: 'Danh sách ID công việc được nhắc đến qua /',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  taskIds?: string[];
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

  @ApiPropertyOptional({ description: 'Từ khóa tìm kiếm nội dung tin nhắn' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ description: 'Chỉ lấy các tin nhắn đang được ghim' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  pinnedOnly?: boolean;
}

export class TogglePinMessageDto {
  @ApiPropertyOptional({ description: 'Trạng thái ghim mong muốn (mặc định đảo ngược)' })
  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;
}
