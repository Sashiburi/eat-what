import { Router as createRouter, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { createUlid } from '../../lib/ids.js';
import { nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';
import { writeAuditLog } from '../notifications/service.js';
import { reviewSchema, type ReviewInput } from './schema.js';

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }

export function createReviewRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);

  router.get('/orders/:orderId/review', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const order = database.sqlite.prepare('SELECT id, member_id AS memberId, status FROM orders WHERE id = ? AND family_id = ?').get(req.params.orderId, current.familyId) as { id: string; memberId: string; status: string } | undefined;
      if (!order || (current.role === 'DINER' && order.memberId !== current.id)) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      const review = database.sqlite.prepare('SELECT id, taste_score AS tasteScore, satiety, eat_again AS eatAgain, comment, created_at AS createdAt, updated_at AS updatedAt FROM meal_reviews WHERE order_id = ?').get(req.params.orderId) as Record<string, unknown> | undefined;
      respond(res, review ? { ...review, eatAgain: Boolean(review.eatAgain) } : null);
    } catch (error) { next(error); }
  });

  router.put('/orders/:orderId/review', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      if (current.role !== 'DINER') throw new AppError(403, 'FORBIDDEN', '仅孕妇可以提交评价');
      const input = reviewSchema.parse(req.body) as ReviewInput;
      const order = database.sqlite.prepare('SELECT id, status, member_id AS memberId, completed_at AS completedAt FROM orders WHERE id = ? AND family_id = ?').get(req.params.orderId, current.familyId) as { id: string; status: string; memberId: string; completedAt: string | null } | undefined;
      if (!order || order.memberId !== current.id) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (order.status !== 'COMPLETED' || !order.completedAt) throw new AppError(422, 'REVIEW_NOT_ALLOWED', '订单完成后才可以评价');
      const existing = database.sqlite.prepare('SELECT id, created_at AS createdAt FROM meal_reviews WHERE order_id = ?').get(order.id) as { id: string; createdAt: string } | undefined;
      const now = nowUtc();
      if (existing && Date.parse(now) - Date.parse(existing.createdAt) > 24 * 60 * 60 * 1000) throw new AppError(422, 'REVIEW_NOT_ALLOWED', '评价提交已超过 24 小时');
      database.sqlite.transaction(() => {
        if (existing) {
          database.sqlite.prepare('UPDATE meal_reviews SET taste_score = ?, satiety = ?, eat_again = ?, comment = ?, updated_at = ? WHERE id = ?').run(input.tasteScore, input.satiety, input.eatAgain ? 1 : 0, input.comment, now, existing.id);
        } else {
          database.sqlite.prepare('INSERT INTO meal_reviews (id, order_id, member_id, taste_score, satiety, eat_again, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), order.id, current.id, input.tasteScore, input.satiety, input.eatAgain ? 1 : 0, input.comment, now, now);
        }
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: existing ? 'MEAL_REVIEW_UPDATED' : 'MEAL_REVIEW_CREATED', entityType: 'ORDER', entityId: order.id, summary: { tasteScore: input.tasteScore, satiety: input.satiety, eatAgain: input.eatAgain }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, { ...input, orderId: order.id, updatedAt: now }, existing ? 200 : 201);
    } catch (error) { next(error); }
  });

  router.get('/admin/reviews/summary', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      if (current.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以查看评价汇总');
      const rows = database.sqlite.prepare(`SELECT oi.dish_id AS dishId, json_extract(oi.snapshot_json, '$.name') AS dishName, COUNT(mr.id) AS reviewCount, ROUND(AVG(mr.taste_score), 1) AS averageTasteScore, SUM(CASE WHEN mr.eat_again = 1 THEN 1 ELSE 0 END) AS eatAgainCount FROM meal_reviews mr JOIN order_items oi ON oi.order_id = mr.order_id WHERE mr.order_id IN (SELECT id FROM orders WHERE family_id = ?) GROUP BY oi.dish_id, json_extract(oi.snapshot_json, '$.name') ORDER BY reviewCount DESC`).all(current.familyId);
      respond(res, { items: rows });
    } catch (error) { next(error); }
  });
  return router;
}
