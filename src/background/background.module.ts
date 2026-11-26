import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { OverdueCronService } from './overdue-cron.service';

@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [OverdueCronService],
  exports: [OverdueCronService],
})
export class BackgroundModule {}
