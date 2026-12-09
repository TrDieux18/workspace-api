import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class PresenceHeartbeatDto {
  @ApiProperty({ description: 'ID workspace đang hoạt động' })
  @IsUUID()
  workspaceId!: string;
}
