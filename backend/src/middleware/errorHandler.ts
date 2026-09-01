import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = String(res.locals.requestId ?? 'unknown');
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: '请求参数不合法',
        requestId,
        details: { issues: error.issues.map((issue) => ({ path: issue.path, message: issue.message })) }
      }
    });
    return;
  }
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE' ? '图片不能超过 5MB' : '图片上传参数不合法';
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message, requestId } });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        requestId,
        ...(error.details ? { details: error.details } : {})
      }
    });
    return;
  }

  req.log?.error({ err: error, requestId }, 'Unhandled request error');
  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: '服务器内部错误',
      requestId
    }
  });
};
