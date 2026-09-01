import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { Router as createRouter, type RequestHandler, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { createUlid } from '../../lib/ids.js';
import { businessDate, nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const allowedFormats = new Set(['jpeg', 'png', 'webp']);

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }

export function createUploadRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  router.post('/uploads/images', requireMember(database, env), upload.single('file') as RequestHandler, async (req, res, next) => {
    let outputPath: string | undefined;
    try {
      const current = currentMember(res);
      if (current.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以上传图片');
      if (!req.file) throw new AppError(400, 'VALIDATION_ERROR', '请上传图片文件');
      const metadata = await sharp(req.file.buffer).rotate().metadata();
      if (!metadata.format || !allowedFormats.has(metadata.format)) throw new AppError(400, 'VALIDATION_ERROR', '仅支持 JPEG、PNG 或 WebP 图片');
      const image = await sharp(req.file.buffer).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      const id = createUlid();
      const [year, month] = businessDate().split('-');
      const relativePath = `dishes/${year}/${month}/${id}.webp`;
      outputPath = path.resolve(env.UPLOAD_DIR, relativePath);
      await fs.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.writeFile(outputPath, image.data, { flag: 'wx' });
      const now = nowUtc();
      database.sqlite.prepare('INSERT INTO uploads (id, family_id, relative_path, mime_type, size_bytes, width, height, referenced, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)').run(id, current.familyId, relativePath, 'image/webp', image.info.size, image.info.width, image.info.height, now, now);
      respond(res, { uploadId: id, url: `/uploads/${relativePath}`, width: image.info.width, height: image.info.height, size: image.info.size }, 201);
    } catch (error) {
      if (outputPath) await fs.unlink(outputPath).catch(() => undefined);
      next(error);
    }
  });
  return router;
}
