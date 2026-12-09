import { Module } from '@nestjs/common';
import { ChatModule } from '@/api/chat/chat.module';
import { PresenceModule } from '@/api/presence/presence.module';
import { RealtimeGateway } from './realtime.gateway';

@Module({
  imports: [PresenceModule, ChatModule],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
