import { Router as createRouter, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { businessDate } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown): void { res.json({ data, meta: { requestId: res.locals.requestId } }); }

export function createDashboardRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  router.get('/dashboard', requireMember(database, env), (req, res, next) => {
    try {
      const current = currentMember(res);
      const date = typeof req.query.date === 'string' ? req.query.date : businessDate();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError(400, 'VALIDATION_ERROR', '日期格式无效');
      const settings = database.sqlite.prepare('SELECT meal_type AS mealType, cutoff_time AS cutoffTime FROM meal_settings WHERE family_id = ? ORDER BY CASE meal_type WHEN \'breakfast\' THEN 1 WHEN \'lunch\' THEN 2 ELSE 3 END').all(current.familyId) as Array<{ mealType: string; cutoffTime: string }>;
      const meals = settings.map((setting) => {
        const order = database.sqlite.prepare('SELECT id, status, version FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ? AND (? = \'ADMIN\' OR member_id = ?)').get(current.familyId, date, setting.mealType, current.role, current.id) as { id: string; status: string; version: number } | undefined;
        const availableDishCount = Number((database.sqlite.prepare("SELECT COUNT(*) AS count FROM dishes d WHERE d.family_id = ? AND d.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM json_each(d.applicable_meals_json) WHERE value = ?)").get(current.familyId, setting.mealType) as { count: number }).count);
        return { mealType: setting.mealType, cutoffAt: `${date}T${setting.cutoffTime}:00+08:00`, availableDishCount, order: order ?? null };
      });
      const pending = current.role === 'ADMIN' ? Number((database.sqlite.prepare("SELECT COUNT(*) AS count FROM orders WHERE family_id = ? AND status IN ('SUBMITTED', 'SERVED', 'CHANGE_REQUIRED')").get(current.familyId) as { count: number }).count) : undefined;
      respond(res, { date, meals, ...(pending === undefined ? {} : { pendingOrderCount: pending }) });
    } catch (error) { next(error); }
  });
  return router;
}
