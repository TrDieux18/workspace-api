import { HttpStatus, UnprocessableEntityException, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { setupOpenApi } from './utils/setup-openapi';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // 1. Trust proxy (hỗ trợ khi chạy sau Nginx/Cloudflare)
  app.set('trust proxy', 1);

  // 2. Bảo mật HTTP headers (bỏ qua /api-docs để không chặn CDN & script của Scalar OpenAPI)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path?.startsWith('/api-docs') || req.url?.startsWith('/api-docs')) {
      return next();
    }
    return helmet()(req, res, next);
  });

  // 3. Nén dữ liệu phản hồi (Gzip compression)
  app.use(compression());

  // 4. Parse Cookies
  app.use(cookieParser());

  // 5. Rate limiting (giới hạn 1000 request / 15 phút)
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 1000,
    }),
  );

  const configService = app.get(ConfigService);
  const corsOrigin = configService.get<string>('app.corsOrigin', '*');
  const apiPrefix = configService.get<string>('app.apiPrefix', 'api');

  // Stricter rate limit for unauthenticated auth entrypoints.
  app.use(
    [
      `/${apiPrefix}/v1/auth/login`,
      `/${apiPrefix}/v1/auth/register`,
      `/${apiPrefix}/v1/auth/google`,
      `/${apiPrefix}/v1/auth/forgot-password`,
      `/${apiPrefix}/v1/auth/reset-password`,
    ],
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        statusCode: 429,
        message: 'Quá nhiều yêu cầu xác thực, vui lòng thử lại sau 15 phút',
      },
    }),
  );

  // 6. Cho phép CORS
  app.enableCors({
    origin: corsOrigin === '*' ? true : corsOrigin.split(','),
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    credentials: true,
  });

  // 7. Global API Prefix (mặc định: /api)
  app.setGlobalPrefix(apiPrefix);

  // 8. API Versioning (định dạng URL: /api/v1/...)
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  // 9. Global Validation Pipe & Exception Filter
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      exceptionFactory: (errors) => new UnprocessableEntityException(errors),
    }),
  );

  // 10. Kích hoạt Scalar API
  setupOpenApi(app);

  const port =
    Number(process.env.PORT) || configService.get<number>('app.port', 3000);
  await app.listen(port, '0.0.0.0');

  console.log(`🚀 Server đang chạy tại: http://localhost:${port}/${apiPrefix}/v1`);
  console.log(`📚 Scalar sẵn sàng tại: http://localhost:${port}/api-docs`);
}

void bootstrap();
