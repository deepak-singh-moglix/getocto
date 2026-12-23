import './env';
import 'reflect-metadata';
import { config, configProblems, configSummary } from './config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import compression from 'compression';
import { join } from 'path';
import { findRepoRoot, rememberOrigin } from './common/util';
import { siteMiddleware } from './site/site.middleware';
import { accessLog, createLoggers, requestLog, WinstonNestLogger } from './common/logger';

async function bootstrap() {
  const logs = createLoggers();
  const logger = new WinstonNestLogger(logs.app);
  // Settings first: a wrong value stops here with every problem listed, before anything starts.
  const problems = configProblems();
  for (const w of problems.warnings) logs.app.warn(w, { context: 'Config' });
  if (problems.errors.length) {
    logs.app.error(`Settings in ${problems.file} need fixing:\n  - ${problems.errors.join('\n  - ')}`, { context: 'Config' });
    setTimeout(() => process.exit(1), 300);
    return;
  }
  logs.app.info(configSummary(), { context: 'Config' });
  // Log a crash, then exit so systemd starts a clean process (half-broken state is worse than a restart).
  const crash = (what: string) => (e: any) => {
    logs.app.error(`${what}: ${e?.message ?? e}`, { context: 'Process', stack: e?.stack });
    setTimeout(() => process.exit(1), 500).unref();
  };
  process.on('uncaughtException', crash('Uncaught exception'));
  process.on('unhandledRejection', crash('Unhandled rejection'));

  const app = await NestFactory.create(AppModule, { rawBody: true, bufferLogs: true });
  app.useLogger(logger);
  // First: every request gets an id that its log lines carry, and API calls log START / COMPLETED.
  app.use(requestLog(logs.app));
  // Every request (API, website, portals, media) gets an access-log line.
  app.use(accessLog(logs.access));
  app.setGlobalPrefix('api');
  // Links on WhatsApp point at the address people reach us on (tunnel / domain).
  app.use((req: any, _res: any, next: () => void) => {
    rememberOrigin(req);
    next();
  });
  // One process: the API (/api), the pre-rendered website, and the web apps.
  app.use(compression());
  app.use(siteMiddleware(join(findRepoRoot(), 'apps/web/dist/web')));
  const port = config.port;
  await app.listen(port);
  Logger.log(logs.dir ? `Logs: ${logs.dir} (app.log, error.log, access.log; rotated daily, old days gzipped)` : 'Logs: console only', 'Bootstrap');
  Logger.log(`OCTO running on http://localhost:${port}  (website at /, API at /api, admin at /admin, simulator at /login)`, 'Bootstrap');
}
bootstrap();
