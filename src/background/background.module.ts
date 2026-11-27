import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CronJobsController } from './cron-jobs.controller';
import { CronJobsService } from './cron-jobs.service';
import { OverdueCronService } from './overdue-cron.service';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [CronJobsController],
  providers: [OverdueCronService, CronJobsService],
  exports: [OverdueCronService, CronJobsService],
})
export class BackgroundModule {}
