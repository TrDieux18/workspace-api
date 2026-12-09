import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import appConfig from './config/app.config';
import { PrismaModule } from './prisma/prisma.module';
import { CacheModule } from './cache/cache.module';
import { CommonModule } from './common/common.module';
import { MailModule } from './mail/mail.module';
import { HealthModule } from './api/health/health.module';
import { AuthModule } from './api/auth/auth.module';
import { WorkspacesModule } from './api/workspaces/workspaces.module';
import { StagesModule } from './api/stages/stages.module';
import { ActivitiesModule } from './api/activities/activities.module';
import { DocumentsModule } from './api/documents/documents.module';
import { NotificationsModule } from './api/notifications/notifications.module';
import { UsersModule } from './api/users/users.module';
import { SemestersModule } from './api/semesters/semesters.module';
import { CloudinaryModule } from './cloudinary/cloudinary.module';
import { FilesModule } from './api/files/files.module';
import { UploadModule } from './api/upload/upload.module';
import { BackgroundModule } from './background/background.module';
import { ExamSchedulesModule } from './api/exam-schedules/exam-schedules.module';
import { TenantsModule } from './api/tenants/tenants.module';
import { PresenceModule } from './api/presence/presence.module';
import { ChatModule } from './api/chat/chat.module';
import { RealtimeModule } from './api/realtime/realtime.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      envFilePath: '.env',
    }),
    PrismaModule,
    CacheModule,
    CommonModule,
    MailModule,
    CloudinaryModule,
    HealthModule,
    AuthModule,
    WorkspacesModule,
    StagesModule,
    ActivitiesModule,
    DocumentsModule,
    NotificationsModule,
    UsersModule,
    SemestersModule,
    FilesModule,
    UploadModule,
    BackgroundModule,
    ExamSchedulesModule,
    TenantsModule,
    PresenceModule,
    ChatModule,
    RealtimeModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
