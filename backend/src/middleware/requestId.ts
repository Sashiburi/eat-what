import type { NextFunction, Request, Response } from 'express';
import { createUlid } from '../lib/ids.js';

const requestIdPattern = /^[A-Za-z0-9._-]{1,100}$/;

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const candidate = req.header('X-Request-Id');
  const id = candidate && requestIdPattern.test(candidate) ? candidate : createUlid();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
