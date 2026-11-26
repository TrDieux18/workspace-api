import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';

export class MoveActivityDto {
  @ApiProperty({ description: 'ID của stage đích' })
  @IsUUID('4')
  @IsNotEmpty()
  targetStageId: string;

  @ApiPropertyOptional({ description: 'Vị trí thứ tự mới trong cột', default: 0 })
  @IsInt()
  @IsOptional()
  newPosition?: number;
}
