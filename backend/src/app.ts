import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import type { AppEnv } from './config/env.js';
import type { DatabaseHandle } from './db/client.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createOriginGuard } from './middleware/originGuard.js';
import { requestId } from './middleware/requestId.js';
import { AppError } from './lib/errors.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { createDishTypeRouter } from './modules/dishTypes/routes.js';
import { createDishRouter } from './modules/dishes/routes.js';
import { createOrderRouter } from './modules/orders/routes.js';
import { createNotificationRouter } from './modules/notifications/routes.js';
import { createReviewRouter } from './modules/reviews/routes.js';
import { createDashboardRouter } from './modules/dashboard/routes.js';
import { createUploadRouter } from './modules/uploads/routes.js';
import { requireMember } from './modules/auth/routes.js';
import { openApiDocument } from './openapi/document.js';

export interface AppDependencies {
  env: AppEnv;
  database: DatabaseHandle;
}

export function createApp({ env, database }: AppDependencies) {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  const logger = pino({ level: env.LOG_LEVEL, redact: ['req.headers.cookie', 'req.headers.authorization'] });
  app.use(pinoHttp({ logger }));
  app.use(requestId);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    }
  }));
  app.use(express.json({ limit: '256kb', strict: true }));
  app.use(createOriginGuard(env.PUBLIC_BASE_URL));
  app.use('/uploads', requireMember(database, env), express.static(path.resolve(env.UPLOAD_DIR), {
    index: false,
    fallthrough: false,
    setHeaders: (response) => {
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    }
  }));

  const generalLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });
  const sensitiveLimit = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });
  const uploadLimit = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
  app.use('/api/v1', generalLimit);
  app.use('/api/v1/setup', sensitiveLimit);
  app.use('/api/v1/auth/join', sensitiveLimit);
  app.use('/api/v1/auth/admin/access', sensitiveLimit);
  app.use('/api/v1/uploads/images', uploadLimit);
  app.use('/api/v1', createAuthRouter(database, env));
  app.use('/api/v1', createDishTypeRouter(database, env));
  app.use('/api/v1', createDishRouter(database, env));
  app.use('/api/v1', createOrderRouter(database, env));
  app.use('/api/v1', createNotificationRouter(database, env));
  app.use('/api/v1', createReviewRouter(database, env));
  app.use('/api/v1', createDashboardRouter(database, env));
  app.use('/api/v1', createUploadRouter(database, env));

  app.get('/health/live', (_req, res) => {
    res.status(200).json({ data: { status: 'ok' }, meta: { requestId: res.locals.requestId } });
  });

  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });

  app.get('/health/ready', (_req, res, next) => {
    try {
      database.sqlite.prepare('SELECT 1').get();
      const migrationTable = database.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'").get();
      if (!migrationTable) throw new AppError(503, 'SERVICE_NOT_READY', '数据库迁移尚未完成');
      res.status(200).json({ data: { status: 'ready' }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', '资源不存在'));
  });
  app.use(errorHandler);

  return app;
}
