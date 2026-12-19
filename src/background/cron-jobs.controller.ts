import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { UserRole } from '@prisma/client';
import { Public } from '@/decorators/public.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { Roles } from '@/decorators/roles.decorator';
import { type CronJobName, CronJobsService } from './cron-jobs.service';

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

  @Public()
  @Get('trigger/:name')
  @ApiOperation({ summary: 'Vercel Schedules trigger endpoint (xác thực CRON_SECRET)' })
  async triggerScheduled(
    @Param('name') name: string,
    @Headers('authorization') authorization?: string,
  ) {
    const secret = process.env.CRON_SECRET?.trim();
    const expected = secret ? `Bearer ${secret}` : '';
    const provided = authorization ?? '';
    const isMatch =
      Boolean(secret) &&
      provided.length === expected.length &&
      timingSafeEqual(Buffer.from(provided), Buffer.from(expected));

    if (!isMatch) {
      throw new UnauthorizedException('Invalid cron secret');
    }

    const result = await this.cronJobsService.executeJob(
      name as CronJobName,
      'schedule',
    );
    return { ok: true, name, result };
  }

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
