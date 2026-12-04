import { Router as createRouter, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { businessDate, isOrderLocked } from '../../lib/time.js';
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
      const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : businessDate();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError(400, 'VALIDATION_ERROR', '日期格式无效');
      const today = businessDate();
      const settings = database.sqlite.prepare("SELECT meal_type AS mealType FROM meal_settings WHERE family_id = ? ORDER BY CASE meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 ELSE 3 END").all(current.familyId) as Array<{ mealType: string }>;
      const meals = settings.map((setting) => {
        const order = database.sqlite.prepare('SELECT id, status, version, locked FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ? AND status = \'PLACED\' AND (? = \'ADMIN\' OR member_id = ?)').get(current.familyId, date, setting.mealType, current.role, current.id) as { id: string; status: string; version: number; locked: number } | undefined;
        const availableDishCount = Number((database.sqlite.prepare("SELECT COUNT(*) AS count FROM dishes d WHERE d.family_id = ? AND d.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM json_each(d.applicable_meals_json) WHERE value = ?)").get(current.familyId, setting.mealType) as { count: number }).count);
        return {
          mealType: setting.mealType,
          orderDate: date,
          isLocked: order ? Boolean(order.locked) || isOrderLocked(date) : isOrderLocked(date),
          availableDishCount,
          order: order ? { id: order.id, status: order.status, version: order.version, isLocked: Boolean(order.locked) || isOrderLocked(date) } : null
        };
      });
      const editor = current.role === 'ADMIN' || current.canEditMenu;
      const extra = editor
        ? (() => {
          const pendingOrderCount = Number((database.sqlite.prepare("SELECT COUNT(*) AS count FROM orders WHERE family_id = ? AND status = 'PLACED' AND locked = 0").get(current.familyId) as { count: number }).count);
          const missingMealResult = database.sqlite.prepare(`
            SELECT id, order_date AS orderDate, meal_type AS mealType, member_id AS memberId
            FROM orders
            WHERE family_id = ? AND status = 'PLACED' AND meal_result IS NULL AND order_date <= ?
            ORDER BY order_date DESC
            LIMIT 20
          `).all(current.familyId, today) as Array<{ id: string; orderDate: string; mealType: string; memberId: string }>;
          const todayMissingOrders = meals.filter((meal) => meal.order === null && !meal.isLocked).map((meal) => ({ mealType: meal.mealType }));
          return { pendingOrderCount, todos: { missingMealResults: missingMealResult, todayMissingOrders } };
        })()
        : {};
      respond(res, { date, meals, ...extra });
    } catch (error) { next(error); }
  });
  return router;
}
