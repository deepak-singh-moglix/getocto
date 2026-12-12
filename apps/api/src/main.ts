import './env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import compression from 'compression';
import { join } from 'path';
import { findRepoRoot, rememberOrigin } from './common/util';
import { siteMiddleware } from './site/site.middleware';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.setGlobalPrefix('api');
  // Links on WhatsApp point at the address people reach us on (tunnel / domain).
  app.use((req: any, _res: any, next: () => void) => {
    rememberOrigin(req);
    next();
  });
  // One process: the API (/api), the pre-rendered website, and the web apps.
  app.use(compression());
  app.use(siteMiddleware(join(findRepoRoot(), 'apps/web/dist/web')));
  const port = Number(process.env.PORT || 3000);
  await app.listen(port);
  Logger.log(`OCTO running on http://localhost:${port}  (website at /, API at /api, admin at /admin, simulator at /login)`, 'Bootstrap');
}
bootstrap();
