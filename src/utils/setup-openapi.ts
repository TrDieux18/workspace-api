import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';

export function setupOpenApi(app: INestApplication): OpenAPIObject {
  const configService = app.get(ConfigService);
  const appName = configService.get<string>('app.name', 'PTIT API Gateway');

  const port = configService.get<number>('app.port', 3000);
  const appUrl = configService.get<string>('app.url', `http://localhost:${port}`);

  // 1. Khởi tạo OpenAPI Document Spec
  const config = new DocumentBuilder()
    .setTitle(appName)
    .setDescription(`${appName} documentation`)
    .setVersion('1.0.0')
    .addServer(appUrl, 'Development server')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description: 'Nhập JWT token theo dạng Bearer <token>',
        in: 'header',
      },
      'bearer',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get(
    '/api-docs-json',
    (_req: unknown, res: { json: (body: unknown) => void }) => {
      res.json(document);
    },
  );

  // 2. Render giao diện OpenAPI bằng Scalar với Dark Mode & Modern Sidebar
  app.use(
    '/api-docs',
    apiReference({
      spec: {
        content: document,
      },
      theme: 'default',
      darkMode: true,
      forceDarkModeState: 'dark',
      layout: 'modern',
      showSidebar: true,
      showDeveloperTools: 'always',
      searchHotKey: 'k',
      pageTitle: `${appName} - API Reference`,
    }),
  );

  return document;
}
