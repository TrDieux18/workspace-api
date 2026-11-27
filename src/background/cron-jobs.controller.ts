import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { Roles } from '@/decorators/roles.decorator';
import { CronJobsService } from './cron-jobs.service';

export class RunCronJobDto {
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

@ApiTags('Cron Jobs')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPERADMIN, UserRole.CNBM)
@Controller('cron-jobs')
export class CronJobsController {
  constructor(private readonly cronJobsService: CronJobsService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách cron jobs và trạng thái chạy (SUPERADMIN/CNBM)' })
  listJobs() {
    return this.cronJobsService.listJobs();
  }

  @Post(':name/run')
  @ApiOperation({ summary: 'Kích hoạt chạy ngay một cron job (SUPERADMIN/CNBM)' })
  runNow(@Param('name') name: string, @Body() body?: RunCronJobDto) {
    return this.cronJobsService.runJobNow(name, Boolean(body?.force));
  }

  @Patch(':name/toggle')
  @ApiOperation({ summary: 'Tạm dừng hoặc kích hoạt lại cron job (SUPERADMIN/CNBM)' })
  toggle(@Param('name') name: string) {
    return this.cronJobsService.toggleJob(name);
  }
}
