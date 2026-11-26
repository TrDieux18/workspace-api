import { Module } from '@nestjs/common';
import { FilesModule } from '@/api/files/files.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityExtrasService } from './activity-extras.service';

@Module({
  imports: [FilesModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService, ActivityExtrasService],
  exports: [ActivitiesService, ActivityExtrasService],
})
export class ActivitiesModule {}
