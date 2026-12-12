import './env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { rememberOrigin } from './common/util';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.setGlobalPrefix('api');
  // Links on WhatsApp point at the address people reach us on (tunnel / domain).
  app.use((req: any, _res: any, next: () => void) => {
    rememberOrigin(req);
    next();
  });
  const port = Number(process.env.PORT || 3000);
  await app.listen(port);
  Logger.log(`OCTO running on http://localhost:${port}  (API at /api, simulator at /)`, 'Bootstrap');
}
bootstrap();
