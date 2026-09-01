import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createOriginGuard(publicBaseUrl: string) {
  const allowedOrigin = new URL(publicBaseUrl).origin;
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (safeMethods.has(req.method)) {
      next();
      return;
    }

    const origin = req.header('Origin');
    if (origin !== allowedOrigin) {
      next(new AppError(403, 'ORIGIN_NOT_ALLOWED', '请求来源不合法'));
      return;
    }
    next();
  };
}
