import { Module } from '@nestjs/common';
import { FilesModule } from '@/api/files/files.module';
import { UploadController } from './upload.controller';

@Module({
  imports: [FilesModule],
  controllers: [UploadController],
})
export class UploadModule {}
