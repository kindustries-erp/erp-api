process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import { ZALO_WEBHOOK_PATH } from './v2/modules/customer-care-garage/customer-care.constants';
import { AppModule } from './app.module';
import { RejectUnsafeExtraDataPipe } from '@/v2/core/platform/base/pipes/reject-unsafe-extra-data.pipe';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import {
  GLOBAL_PREFIX,
  applyGlobalPrefix,
} from './common/config/global-prefix.config';
import * as pg from 'pg';

// Parse TIMESTAMP WITHOUT TIME ZONE as UTC instead of local time
pg.types.setTypeParser(1114, (str) => new Date(str + 'Z'));

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const logger = new Logger('Bootstrap');

  // Bảng tính cá nhân 10.000 dòng vượt 10MB: nới riêng đường này, các đường khác giữ trần cũ
  app.use('/api/v2/spreadsheet-personal', json({ limit: '20mb' }));
  // Cho phép body kích thước lớn lên đến 10MB cho ERP payloads
  app.use(
    json({
      limit: '10mb',
      // Webhook Zalo kiểm chữ ký trên body thô: chỉ giữ body thô cho đúng đường này.
      verify: (req: { url?: string; rawBody?: string }, _res, buf) => {
        if (req.url?.includes(ZALO_WEBHOOK_PATH)) {
          req.rawBody = buf.toString('utf8');
        }
      },
    }),
  );
  app.use(urlencoded({ extended: true, limit: '10mb' }));

  // Global prefix: route thường có dạng /api/v1/...; route api/v2 được loại trừ (xem global-prefix.config.ts)
  applyGlobalPrefix(app);

  // Cấu hình Global Exception Filter để bắt chi tiết lỗi 500 (VD: TypeORM crashes)
  app.useGlobalFilters(new AllExceptionsFilter());

  // Kích hoạt CORS chuyên sâu hỗ trợ reverse proxy, NPM và dynamic origins
  app.enableCors({
    origin: true, // Tự động echo Origin của request (hỗ trợ mọi domain, NPM proxy, localhost)
    credentials: true, // Cho phép cookies, authorization headers
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    exposedHeaders: [
      'Content-Range',
      'X-Total-Count',
      'Content-Disposition',
      'Content-Length',
    ],
    maxAge: 86400, // Preflight cache 24h
  });

  // Tự động validate & transform DTO dựa theo class-validator
  // Kiểm extraData trên body thô trước: ValidationPipe sẽ xóa key __proto__ mà không báo lỗi
  app.useGlobalPipes(
    new RejectUnsafeExtraDataPipe(),
    new ValidationPipe({
      whitelist: true, // Loại bỏ các field không khai báo trong DTO
      forbidNonWhitelisted: true,
      transform: true, // Tự convert kiểu dữ liệu (string → number, v.v.)
    }),
  );

  const port = process.env.PORT ?? 3000;

  // Cấu hình Swagger UI
  const config = new DocumentBuilder()
    .setTitle('ERP API Backend')
    .setDescription('Tài liệu API cho hệ thống ERP Kgara')
    .setVersion('1.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      name: 'Authorization',
      in: 'header',
      description:
        'Nhập access_token nhận được từ /api/v1/auth/login. Swagger sẽ tự thêm tiền tố Bearer.',
    })
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  // Dev (`start:dev`) đặt API_HOST_DEFAULT=127.0.0.1 (ghi đè được bằng API_HOST trong .env) để không mở 0.0.0.0 ra mạng; container production không đặt nên vẫn nghe mọi địa chỉ.
  const host = process.env.API_HOST || process.env.API_HOST_DEFAULT;
  await (host ? app.listen(port, host) : app.listen(port));
  logger.log(`🚀 Swagger UI đang chạy tại http://localhost:${port}/api/docs`);
  logger.log(
    `🚀 Server đang chạy tại http://localhost:${port}/${GLOBAL_PREFIX}`,
  );
}
void bootstrap();
