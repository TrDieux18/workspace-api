import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsInt, IsNotEmpty, IsUUID, ValidateNested } from 'class-validator';

export class StageOrderItemDto {
  @ApiProperty({ description: 'ID của stage' })
  @IsUUID('4')
  @IsNotEmpty()
  id: string;

  @ApiProperty({ description: 'Thứ tự vị trí mới' })
  @IsInt()
  position: number;
}

export class ReorderStagesDto {
  @ApiProperty({ description: 'ID của workspace' })
  @IsUUID('4')
  @IsNotEmpty()
  workspaceId: string;

  @ApiProperty({ type: [StageOrderItemDto], description: 'Danh sách stage và thứ tự mới' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StageOrderItemDto)
  stages: StageOrderItemDto[];
}
