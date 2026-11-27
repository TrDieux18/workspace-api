import fs from 'node:fs';
import path from 'node:path';
import {
  HttpStatus,
  INestApplication,
  UnprocessableEntityException,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from './../src/app.module';
import { GlobalExceptionFilter } from './../src/filters/global-exception.filter';
import { PrismaService } from './../src/prisma/prisma.service';
import { setupOpenApi } from './../src/utils/setup-openapi';

const SEEDED_USERS = new Map<
  string,
  {
    id: string;
    email: string;
    username: string;
    name: string;
    phone: string | null;
    major: string | null;
    dateOfBirth: Date | null;
    role: UserRole;
    avatar: string | null;
    isActive: boolean;
    tenantId: string | null;
    createdAt: Date;
    updatedAt: Date;
  }
>([
  [
    'user-superadmin',
    {
      id: 'user-superadmin',
      email: 'superadmin@ptit.edu.vn',
      username: 'superadmin',
      name: 'Super Admin',
      phone: null,
      major: null,
      dateOfBirth: null,
      role: UserRole.SUPERADMIN,
      avatar: null,
      isActive: true,
      tenantId: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  ],
  [
    'user-cnbm',
    {
      id: 'user-cnbm',
      email: 'cnbm@ptit.edu.vn',
      username: 'cnbm',
      name: 'Chu nhiem Bo mon',
      phone: null,
      major: null,
      dateOfBirth: null,
      role: UserRole.CNBM,
      avatar: null,
      isActive: true,
      tenantId: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  ],
  [
    'user-gv',
    {
      id: 'user-gv',
      email: 'gv@ptit.edu.vn',
      username: 'gv',
      name: 'Giang vien',
      phone: null,
      major: null,
      dateOfBirth: null,
      role: UserRole.GV,
      avatar: null,
      isActive: true,
      tenantId: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  ],
]);

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function expandFeEndpointVariants(method: string, rawEndpoint: string): string[] {
  const pathWithoutQuery = rawEndpoint.split('?')[0];
  if (rawEndpoint.includes('join-requests') && rawEndpoint.includes('${decision}')) {
    return ['accept', 'reject'].map(
      (action) =>
        `/api/v1${pathWithoutQuery.replace('${decision}', action).replace(/\$\{[^}]+\}/g, 'param')}`,
    );
  }
  if (rawEndpoint.includes('/workspaces/${workspaceId}/${decision}')) {
    return ['accept-invitation', 'reject-invitation'].map(
      (action) =>
        `/api/v1${pathWithoutQuery.replace('${decision}', action).replace(/\$\{[^}]+\}/g, 'param')}`,
    );
  }
  return [`/api/v1${pathWithoutQuery.replace(/\$\{[^}]+\}/g, 'param')}`];
}

function openApiPathMatches(openApiPath: string, concretePath: string): boolean {
  const specSegments = openApiPath.split('/').filter(Boolean);
  const concreteSegments = concretePath.split('/').filter(Boolean);
  if (specSegments.length !== concreteSegments.length) return false;
  return specSegments.every(
    (seg, idx) =>
      (seg.startsWith('{') && seg.endsWith('}')) || seg === concreteSegments[idx],
  );
}

describe('API Gateway Integration & FE OpenAPI Contract (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let tokens: Record<'SUPERADMIN' | 'CNBM' | 'GV', string>;

  const mockPrisma = {
    $connect: vi.fn().mockResolvedValue(undefined),
    $disconnect: vi.fn().mockResolvedValue(undefined),
    $runCommandRaw: vi
      .fn()
      .mockRejectedValue(new Error('Use the mongodb provider')),
    $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    $queryRawUnsafe: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    user: {
      findUnique: vi
        .fn()
        .mockImplementation(({ where }: { where?: { id?: string } }) =>
          Promise.resolve(
            where?.id ? (SEEDED_USERS.get(where.id) ?? null) : null,
          ),
        ),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    tenant: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    workspace: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    document: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    activity: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
    },
  };

  beforeAll(async () => {
    process.env.CRON_ENABLED = 'false';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        exceptionFactory: (errors) => new UnprocessableEntityException(errors),
      }),
    );
    setupOpenApi(app);

    await app.init();

    jwtService = app.get(JwtService);
    tokens = {
      SUPERADMIN: jwtService.sign({
        sub: 'user-superadmin',
        email: 'superadmin@ptit.edu.vn',
        role: UserRole.SUPERADMIN,
      }),
      CNBM: jwtService.sign({
        sub: 'user-cnbm',
        email: 'cnbm@ptit.edu.vn',
        role: UserRole.CNBM,
      }),
      GV: jwtService.sign({
        sub: 'user-gv',
        email: 'gv@ptit.edu.vn',
        role: UserRole.GV,
      }),
    };
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /api-docs-json serves valid OpenAPI 3 spec covering all FE apiClient calls', async () => {
    const res = await request(app.getHttpServer()).get('/api-docs-json').expect(200);
    const spec = res.body as OpenAPIObject;

    expect(spec.openapi).toMatch(/^3\./);
    const paths = spec.paths ?? {};

    const requiredEndpoints = [
      '/api/v1/auth/login',
      '/api/v1/users',
      '/api/v1/semesters',
      '/api/v1/workspaces',
      '/api/v1/stages',
      '/api/v1/activities',
      '/api/v1/documents',
      '/api/v1/files',
      '/api/v1/upload/file',
      '/api/v1/notifications',
      '/api/v1/exam-schedules',
      '/api/v1/tenants',
      '/api/v1/cron-jobs',
      '/api/health/ready',
    ];
    for (const endpoint of requiredEndpoints) {
      expect(paths).toHaveProperty(endpoint);
    }

    const feSrcDir = path.resolve(__dirname, '../../crm-fe-v2/src');
    if (fs.existsSync(feSrcDir)) {
      const files = collectTsFiles(feSrcDir);
      const unmatched: string[] = [];
      const callRegex =
        /apiClient\.(get|post|patch|put|delete|upload)(?:<[^>]*>)?\(\s*(['"`])([^'"`]+)\2(?:\s*,\s*[^,)]+,\s*['"](POST|PATCH|PUT)['"])?/g;

      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        for (const match of content.matchAll(callRegex)) {
          const rawMethod = match[1].toLowerCase();
          const method =
            rawMethod === 'upload' ? (match[4] || 'post').toLowerCase() : rawMethod;
          const variants = expandFeEndpointVariants(method, match[3]);

          for (const candidatePath of variants) {
            const matched = Object.entries(paths).some(([specPath, pathItem]) => {
              if (!openApiPathMatches(specPath, candidatePath)) return false;
              const operations = pathItem as Record<string, unknown>;
              return Boolean(operations[method]);
            });
            if (!matched) {
              unmatched.push(
                `${method.toUpperCase()} ${candidatePath} (${path.relative(feSrcDir, file)})`,
              );
            }
          }
        }
      }

      expect(unmatched).toEqual([]);
    }
  });

  it('GET /api/health/ready reports healthy database indicator', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health/ready')
      .expect(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        status: 'ok',
      }),
    );
  });

  it('enforces JWT auth and RBAC matrix across SUPERADMIN, CNBM, and GV roles', async () => {
    await request(app.getHttpServer()).get('/api/v1/workspaces').expect(401);
    await request(app.getHttpServer()).get('/api/v1/users').expect(401);
    await request(app.getHttpServer()).get('/api/v1/tenants').expect(401);
    await request(app.getHttpServer()).get('/api/v1/cron-jobs').expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/tenants')
      .set('Authorization', `Bearer ${tokens.GV}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/cron-jobs')
      .set('Authorization', `Bearer ${tokens.GV}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/users/export')
      .set('Authorization', `Bearer ${tokens.GV}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${tokens.GV}`)
      .expect(200);

    const cnbmCronRes = await request(app.getHttpServer())
      .get('/api/v1/cron-jobs')
      .set('Authorization', `Bearer ${tokens.CNBM}`)
      .expect(200);
    const cronBody = cnbmCronRes.body as {
      jobs: Array<{ name: string }>;
    };
    expect(cronBody.jobs.map((job) => job.name)).toEqual([
      'task-deadlines',
      'semester-status-sync',
      'exam-schedule-reminder',
      'weekly-digest',
      'notification-cleanup',
    ]);

    await request(app.getHttpServer())
      .get('/api/v1/tenants')
      .set('Authorization', `Bearer ${tokens.CNBM}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/tenants')
      .set('Authorization', `Bearer ${tokens.SUPERADMIN}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/cron-jobs')
      .set('Authorization', `Bearer ${tokens.SUPERADMIN}`)
      .expect(200);
  });

  it('bypasses JwtAuthGuard on @Public() endpoints', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/workspaces/invite-info/non-existent-code')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/documents/public/00000000-0000-0000-0000-000000000000')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/activities/public/00000000-0000-0000-0000-000000000000')
      .expect(404);
  });

  it('formats DTO validation errors via GlobalExceptionFilter (422)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email' })
      .expect(422);

    expect(res.body).toEqual(
      expect.objectContaining({
        statusCode: 422,
        path: '/api/v1/auth/login',
        timestamp: expect.any(String),
        message: expect.anything(),
      }),
    );
  });
});
