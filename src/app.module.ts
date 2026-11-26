import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import appConfig from './config/app.config';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { HealthModule } from './api/health/health.module';
import { AuthModule } from './api/auth/auth.module';
import { WorkspacesModule } from './api/workspaces/workspaces.module';
import { StagesModule } from './api/stages/stages.module';
import { ActivitiesModule } from './api/activities/activities.module';
import { DocumentsModule } from './api/documents/documents.module';
import { NotificationsModule } from './api/notifications/notifications.module';
import { UsersModule } from './api/users/users.module';
import { SemestersModule } from './api/semesters/semesters.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      envFilePath: '.env',
    }),
    PrismaModule,
    CommonModule,
    HealthModule,
    AuthModule,
    WorkspacesModule,
    StagesModule,
    ActivitiesModule,
    DocumentsModule,
    NotificationsModule,
    UsersModule,
    SemestersModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
