import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateCommentDto {
  @ApiProperty({ description: 'Nội dung bình luận', example: 'Đã hoàn thành thiết kế, nhờ team review.' })
  @IsString()
  @IsNotEmpty({ message: 'Nội dung bình luận không được để trống' })
  content: string;

  @ApiPropertyOptional({ description: 'ID của comment cha nếu là câu trả lời' })
  @IsUUID('4')
  @IsOptional()
  parentCommentId?: string;
}
