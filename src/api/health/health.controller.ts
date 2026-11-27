import { Controller, Get, Optional, VERSION_NEUTRAL } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckResult,
  HealthCheckService,
  HttpHealthIndicator,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import { CacheService } from '@/cache/cache.service';
import { AllConfigType } from '@/config/config.type';
import { Environment } from '@/constants/app.constant';
import { Public } from '@/decorators/public.decorator';
import { PrismaService } from '@/prisma/prisma.service';

@ApiTags('Health')
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private configService: ConfigService<AllConfigType>,
    private health: HealthCheckService,
    private http: HttpHealthIndicator,
    private prismaHealth: PrismaHealthIndicator,
    private prisma: PrismaService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  @Public()
  @ApiOperation({ summary: 'Health check' })
  @Get()
  @HealthCheck()
  async check(): Promise<HealthCheckResult> {
    const list = [
      () => this.prismaHealth.pingCheck('database', this.prisma),
      ...(this.cacheService?.isAvailable()
        ? [
            async () => {
              const res = await this.cacheService!.ping();
              return {
                cache: {
                  status: (res.connected ? 'up' : 'down') as 'up' | 'down',
                  ...(res.latencyMs !== undefined && {
                    latencyMs: res.latencyMs,
                  }),
                },
              };
            },
          ]
        : []),
      ...(this.configService.get('app.nodeEnv', { infer: true }) ===
      Environment.DEVELOPMENT
        ? [
            () =>
              this.http.pingCheck(
                'api-docs',
                `${this.configService.get('app.url', { infer: true })}/api-docs`,
              ),
          ]
        : []),
    ];
    return this.health.check(list);
  }

  @Public()
  @ApiOperation({ summary: 'Readiness check' })
  @Get('ready')
  @HealthCheck()
  async ready(): Promise<HealthCheckResult> {
    return this.health.check([
      () => this.prismaHealth.pingCheck('database', this.prisma),
      ...(this.cacheService?.isAvailable()
        ? [
            async () => {
              const res = await this.cacheService!.ping();
              return {
                cache: {
                  status: (res.connected ? 'up' : 'down') as 'up' | 'down',
                  ...(res.latencyMs !== undefined && {
                    latencyMs: res.latencyMs,
                  }),
                },
              };
            },
          ]
        : []),
    ]);
  }
}
