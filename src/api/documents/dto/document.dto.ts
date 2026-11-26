import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DocumentStatus, DocumentType } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateDocumentDto {
  @ApiProperty({ description: 'ID của workspace' })
  @IsUUID('4')
  @IsNotEmpty()
  workspaceId: string;

  @ApiPropertyOptional({ description: 'ID của thư mục cha' })
  @IsUUID('4')
  @IsOptional()
  folderId?: string;

  @ApiProperty({ description: 'Tiêu đề tài liệu / Ghi chú', example: 'Quy trình Onboarding thành viên' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  title: string;

  @ApiPropertyOptional({ description: 'Nội dung chi tiết / Markdown' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: DocumentStatus, default: DocumentStatus.DRAFT })
  @IsEnum(DocumentStatus)
  @IsOptional()
  status?: DocumentStatus;

  @ApiPropertyOptional({ enum: DocumentType, default: DocumentType.FILE })
  @IsEnum(DocumentType)
  @IsOptional()
  type?: DocumentType;

  @ApiPropertyOptional({ description: 'Link URL liên kết ngoài nếu có' })
  @IsString()
  @IsOptional()
  linkUrl?: string;

  @ApiPropertyOptional({ description: 'ID file đã upload lên Cloudinary' })
  @IsUUID('4')
  @IsOptional()
  fileId?: string;
}

export class UpdateDocumentDto {
  @ApiPropertyOptional({ description: 'ID của thư mục mới' })
  @IsUUID('4')
  @IsOptional()
  folderId?: string;

  @ApiPropertyOptional({ description: 'Tiêu đề tài liệu' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  title?: string;

  @ApiPropertyOptional({ description: 'Nội dung tài liệu' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: DocumentStatus })
  @IsEnum(DocumentStatus)
  @IsOptional()
  status?: DocumentStatus;

  @ApiPropertyOptional({ description: 'Link URL liên kết' })
  @IsString()
  @IsOptional()
  linkUrl?: string;

  @ApiPropertyOptional({ description: 'ID file đính kèm mới' })
  @IsUUID('4')
  @IsOptional()
  fileId?: string;
}

export class CreateFolderDto {
  @ApiProperty({ description: 'ID của workspace' })
  @IsUUID('4')
  @IsNotEmpty()
  workspaceId: string;

  @ApiPropertyOptional({ description: 'ID thư mục cha' })
  @IsUUID('4')
  @IsOptional()
  parentId?: string;

  @ApiProperty({ description: 'Tên thư mục', example: 'Tài liệu Kỹ thuật' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;
}

export class UpdateFolderDto {
  @ApiPropertyOptional({ description: 'Tên thư mục mới' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: 'ID thư mục cha' })
  @IsUUID('4')
  @IsOptional()
  parentId?: string;
}

export class QueryDocumentDto {
  @ApiProperty({ description: 'ID của workspace' })
  @IsUUID('4')
  @IsNotEmpty()
  workspaceId: string;

  @ApiPropertyOptional({ description: 'Lọc theo thư mục' })
  @IsUUID('4')
  @IsOptional()
  folderId?: string;

  @ApiPropertyOptional({ description: 'Từ khóa tìm kiếm' })
  @IsString()
  @IsOptional()
  search?: string;
}
