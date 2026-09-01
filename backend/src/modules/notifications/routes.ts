import { Router as createRouter, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }

export function createNotificationRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);

  router.get('/notifications', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const unreadOnly = req.query.unreadOnly === 'true';
      const rows = database.sqlite.prepare(`SELECT id, type, title, body, entity_type AS entityType, entity_id AS entityId, read_at AS readAt, created_at AS createdAt FROM notifications WHERE family_id = ? AND recipient_member_id = ? ${unreadOnly ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT 100`).all(current.familyId, current.id);
      respond(res, { items: rows, unreadCount: Number((database.sqlite.prepare('SELECT COUNT(*) AS count FROM notifications WHERE recipient_member_id = ? AND read_at IS NULL').get(current.id) as { count: number }).count) });
    } catch (error) { next(error); }
  });

  router.post('/notifications/:notificationId/read', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const result = database.sqlite.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?), updated_at = ? WHERE id = ? AND family_id = ? AND recipient_member_id = ?').run(nowUtc(), nowUtc(), req.params.notificationId, current.familyId, current.id);
      if (result.changes === 0) throw new AppError(404, 'NOT_FOUND', '提醒不存在');
      respond(res, { id: req.params.notificationId, readAt: nowUtc() });
    } catch (error) { next(error); }
  });

  router.post('/notifications/read-all', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      database.sqlite.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?), updated_at = ? WHERE family_id = ? AND recipient_member_id = ?').run(nowUtc(), nowUtc(), current.familyId, current.id);
      respond(res, { read: true });
    } catch (error) { next(error); }
  });

  return router;
}
