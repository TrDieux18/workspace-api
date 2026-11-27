import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TenantStatus } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class QueryTenantDto {
  @ApiPropertyOptional({ description: 'Tìm theo mã, tên hoặc địa chỉ đơn vị' })
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ enum: TenantStatus })
  @IsEnum(TenantStatus)
  @IsOptional()
  status?: TenantStatus;
}

export class CreateTenantDto {
  @ApiProperty({ description: 'Mã đơn vị duy nhất', example: 'PTIT_HN' })
  @IsString()
  @IsNotEmpty({ message: 'Mã đơn vị không được để trống' })
  @MaxLength(100)
  code: string;

  @ApiProperty({
    description: 'Tên đơn vị / cơ sở',
    example: 'Học viện Công nghệ Bưu chính Viễn thông - Cơ sở Hà Nội',
  })
  @IsString()
  @IsNotEmpty({ message: 'Tên đơn vị không được để trống' })
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({ description: 'Địa chỉ' })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  address?: string;

  @ApiPropertyOptional({ enum: TenantStatus, default: TenantStatus.active })
  @IsEnum(TenantStatus)
  @IsOptional()
  status?: TenantStatus;

  @ApiPropertyOptional({ description: 'ID người quản lý / chủ sở hữu đơn vị' })
  @IsUUID('4')
  @IsOptional()
  ownerId?: string;
}

export class UpdateTenantDto {
  @ApiPropertyOptional({ description: 'Tên đơn vị / cơ sở' })
  @IsString()
  @MaxLength(255)
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({ description: 'Địa chỉ' })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  address?: string | null;

  @ApiPropertyOptional({ enum: TenantStatus })
  @IsEnum(TenantStatus)
  @IsOptional()
  status?: TenantStatus;

  @ApiPropertyOptional({ description: 'ID chủ sở hữu đơn vị' })
  @IsUUID('4')
  @IsOptional()
  ownerId?: string | null;
}
