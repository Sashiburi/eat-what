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
import { requireMember, requireMenuEdit, type MemberSession } from '../auth/routes.js';
import { notifyFamily, writeAuditLog } from '../notifications/service.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const allowedFormats = new Set(['jpeg', 'png', 'webp']);

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }

export function createDishImageRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);
  const menuEditor = requireMenuEdit();

  router.post('/dish-images', authenticated, menuEditor, upload.single('file') as RequestHandler, async (req, res, next) => {
    let outputPath: string | undefined;
    try {
      const current = currentMember(res);
      if (!req.file) throw new AppError(400, 'VALIDATION_ERROR', '请上传图片文件');
      const metadata = await sharp(req.file.buffer).rotate().metadata();
      if (!metadata.format || !allowedFormats.has(metadata.format)) throw new AppError(400, 'VALIDATION_ERROR', '仅支持 JPEG、PNG 或 WebP 图片');
      const image = await sharp(req.file.buffer).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      const id = createUlid();
      const [year, month] = businessDate().split('-');
      const relativePath = `dish-images/${year}/${month}/${id}.webp`;
      outputPath = path.resolve(env.UPLOAD_DIR, relativePath);
      await fs.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.writeFile(outputPath, image.data, { flag: 'wx' });
      const now = nowUtc();
      const result = database.sqlite.transaction(() => {
        database.sqlite.prepare('INSERT INTO dish_images (id, family_id, relative_path, original_name, mime_type, size_bytes, width, height, reference_count, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)').run(id, current.familyId, relativePath, path.basename(req.file!.originalname || 'image'), 'image/webp', image.info.size, image.info.width, image.info.height, current.id, now);
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_IMAGE_UPDATED', title: '家庭图片库有更新', body: '新增了一张菜品图片', entityType: 'DISH_IMAGE', entityId: id, dedupeKey: `dish-image:${current.familyId}:${id}:1`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_IMAGE_UPLOADED', entityType: 'DISH_IMAGE', entityId: id, summary: { sizeBytes: image.info.size, width: image.info.width, height: image.info.height }, requestId: String(res.locals.requestId), now });
        return { dishImageId: id, url: `/uploads/${relativePath}`, width: image.info.width, height: image.info.height, size: image.info.size, referenceCount: 0 };
      })();
      respond(res, result, 201);
    } catch (error) {
      if (outputPath) await fs.unlink(outputPath).catch(() => undefined);
      next(error);
    }
  });

  router.get('/dish-images', authenticated, menuEditor, (req, res, next) => {
    try {
      const current = currentMember(res);
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const pageSize = Math.min(50, Math.max(1, Number.parseInt(String(req.query.pageSize ?? '20'), 10) || 20));
      const total = Number((database.sqlite.prepare('SELECT COUNT(*) AS count FROM dish_images WHERE family_id = ?').get(current.familyId) as { count: number }).count);
      const rows = database.sqlite.prepare(`
        SELECT id, relative_path AS relativePath, original_name AS originalName, size_bytes AS size, width, height, reference_count AS referenceCount, created_at AS createdAt
        FROM dish_images
        WHERE family_id = ?
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `).all(current.familyId, pageSize, (page - 1) * pageSize) as Array<{ id: string; relativePath: string; originalName: string; size: number; width: number; height: number; referenceCount: number; createdAt: string }>;
      respond(res, {
        items: rows.map((row) => ({ dishImageId: row.id, url: `/uploads/${row.relativePath}`, originalName: row.originalName, size: row.size, width: row.width, height: row.height, referenceCount: row.referenceCount, createdAt: row.createdAt })),
        page,
        pageSize,
        total
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/dish-images/:dishImageId', authenticated, menuEditor, (req, res, next) => {
    try {
      const current = currentMember(res);
      const image = database.sqlite.prepare('SELECT id, relative_path AS relativePath, reference_count AS referenceCount FROM dish_images WHERE id = ? AND family_id = ?').get(req.params.dishImageId, current.familyId) as { id: string; relativePath: string; referenceCount: number } | undefined;
      if (!image) throw new AppError(404, 'NOT_FOUND', '图片不存在');
      if (image.referenceCount > 0) throw new AppError(409, 'DISH_IMAGE_IN_USE', '图片仍被菜品引用，不能删除');
      const now = nowUtc();
      database.sqlite.transaction(() => {
        const result = database.sqlite.prepare('DELETE FROM dish_images WHERE id = ? AND family_id = ? AND reference_count = 0').run(image.id, current.familyId);
        if (result.changes === 0) throw new AppError(409, 'DISH_IMAGE_IN_USE', '图片仍被菜品引用，不能删除');
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_IMAGE_UPDATED', title: '家庭图片库有更新', body: '删除了一张菜品图片', entityType: 'DISH_IMAGE', entityId: image.id, dedupeKey: `dish-image:${current.familyId}:${image.id}:deleted`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_IMAGE_DELETED', entityType: 'DISH_IMAGE', entityId: image.id, summary: { relativePath: image.relativePath }, requestId: String(res.locals.requestId), now });
      })();
      const filePath = path.resolve(env.UPLOAD_DIR, image.relativePath);
      if (filePath.startsWith(path.resolve(env.UPLOAD_DIR) + path.sep)) {
        fs.unlink(filePath).catch(() => undefined);
      }
      respond(res, { dishImageId: image.id, deleted: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
