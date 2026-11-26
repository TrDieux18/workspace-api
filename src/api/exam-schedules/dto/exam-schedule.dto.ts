import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class QueryExamScheduleDto {
  @ApiPropertyOptional({ description: 'Tìm theo mã môn, lớp, phòng thi, giảng viên, giám thị' })
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ description: 'Lọc theo mã môn' })
  @IsString()
  @IsOptional()
  subjectCode?: string;

  @ApiPropertyOptional({ description: 'Từ ngày (YYYY-MM-DD)' })
  @IsDateString()
  @IsOptional()
  fromDate?: string;

  @ApiPropertyOptional({ description: 'Đến ngày (YYYY-MM-DD)' })
  @IsDateString()
  @IsOptional()
  toDate?: string;

  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  limit?: number;
}

export class CreateExamScheduleDto {
  @ApiProperty({ description: 'Ngày thi (YYYY-MM-DD hoặc ISO)' })
  @IsDateString()
  @IsNotEmpty()
  examDate: string;

  @ApiProperty({ description: 'Ca thi (>= 1)', example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  examSession: number;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  building?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  campus?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  room?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(50)
  @IsOptional()
  subjectCode?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(50)
  @IsOptional()
  sessionCode?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  examType?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  className?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  lecturer?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  department?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  examiner1?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(100)
  @IsOptional()
  examiner2?: string;
}

export class ImportExamUrlDto {
  @ApiProperty({
    description: 'URL Google Sheets công khai chứa lịch thi',
    example: 'https://docs.google.com/spreadsheets/d/spreadsheet_id/edit?usp=sharing',
  })
  @IsUrl({ require_protocol: true })
  @IsNotEmpty()
  url: string;
}
