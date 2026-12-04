import { Router as createRouter, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { createUlid } from '../../lib/ids.js';
import { nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';
import { notifyFamily, writeAuditLog } from '../notifications/service.js';
import { dishTypeActionSchema, dishTypeCreateSchema, dishTypePatchSchema, type DishTypePatchInput } from './schema.js';

const mealTypes = new Set(['breakfast', 'lunch', 'dinner']);

function member(res: Response): MemberSession {
  return res.locals.member as MemberSession;
}

function isMenuEditor(current: MemberSession): boolean {
  return current.role === 'ADMIN' || current.canEditMenu;
}

function requireMenuEditor(res: Response): MemberSession {
  const current = member(res);
  if (!isMenuEditor(current)) throw new AppError(403, 'FORBIDDEN', '需要管理员或菜单编辑权限');
  return current;
}

function respond(res: Response, data: unknown, status = 200): void {
  res.status(status).json({ data, meta: { requestId: res.locals.requestId } });
}

export function createDishTypeRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);

  router.get('/dish-types', authenticated, (req, res, next) => {
    try {
      const current = member(res);
      const mealType = typeof req.query.mealType === 'string' ? req.query.mealType : undefined;
      const includeInactive = req.query.includeInactive === 'true';
      if (!isMenuEditor(current) && (!mealType || !mealTypes.has(mealType))) throw new AppError(400, 'VALIDATION_ERROR', '家庭成员查询类型时必须提供有效餐次');
      if (mealType && !mealTypes.has(mealType)) throw new AppError(400, 'VALIDATION_ERROR', '餐次参数无效');
      const canIncludeInactive = isMenuEditor(current) && includeInactive;
      const statusClause = canIncludeInactive ? '' : "AND dt.status = 'ACTIVE'";
      const mealClause = mealType ? 'AND EXISTS (SELECT 1 FROM dishes d JOIN dish_type_assignments dta2 ON dta2.dish_id = d.id WHERE dta2.dish_type_id = dt.id AND d.family_id = dt.family_id AND d.status = \'ACTIVE\' AND EXISTS (SELECT 1 FROM json_each(d.applicable_meals_json) WHERE value = ?))' : '';
      // 绑定顺序必须与 SQL 文本中的占位符顺序一致：
      // 1) SELECT 子查询的餐次过滤 → 2) WHERE family_id → 3) WHERE 餐次过滤（mealClause）
      // 修复：旧实现先 params.push(mealType) 再前置/追加 mealType，导致绑定参数比占位符多一个，
      // better-sqlite3 抛 "Too many parameter values were provided"，接口直接 500。
      const bindings: string[] = mealType
        ? [mealType, current.familyId, mealType]
        : [current.familyId];
      const rows = database.sqlite.prepare(`
        SELECT dt.id, dt.name, dt.display_order AS displayOrder, dt.status, dt.version,
          (SELECT COUNT(*) FROM dish_type_assignments dta JOIN dishes d ON d.id = dta.dish_id
            WHERE dta.dish_type_id = dt.id AND d.family_id = dt.family_id AND d.status = 'ACTIVE'
            ${mealType ? "AND EXISTS (SELECT 1 FROM json_each(d.applicable_meals_json) WHERE value = ?)" : ''}) AS availableDishCount
        FROM dish_types dt
        WHERE dt.family_id = ? ${statusClause} ${mealClause}
        ORDER BY dt.display_order ASC, dt.name COLLATE NOCASE ASC
      `).all(...bindings) as Array<Record<string, unknown>>;
      respond(res, rows.map((row) => ({ ...row, availableDishCount: Number(row.availableDishCount) })));
    } catch (error) {
      next(error);
    }
  });

  router.post('/dish-types', authenticated, (req, res, next) => {
    try {
      const current = requireMenuEditor(res);
      const input = dishTypeCreateSchema.parse(req.body);
      const now = nowUtc();
      const id = createUlid();
      const maxOrder = database.sqlite.prepare('SELECT COALESCE(MAX(display_order), -1) AS maxOrder FROM dish_types WHERE family_id = ?').get(current.familyId) as { maxOrder: number };
      const result = database.sqlite.transaction(() => {
        database.sqlite.prepare('INSERT INTO dish_types (id, family_id, name, display_order, status, version, created_at, updated_at) VALUES (?, ?, ?, ?, \'ACTIVE\', 1, ?, ?)').run(id, current.familyId, input.name, maxOrder.maxOrder + 1, now, now);
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `新增了类型“${input.name}”`, entityType: 'DISH_TYPE', entityId: id, dedupeKey: `dish-type:${current.familyId}:${id}:1`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_TYPE_CREATED', entityType: 'DISH_TYPE', entityId: id, summary: { version: 1 }, requestId: String(res.locals.requestId), now });
        return { id, name: input.name, displayOrder: maxOrder.maxOrder + 1, status: 'ACTIVE', version: 1 };
      })();
      respond(res, result, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/dish-types/:dishTypeId', authenticated, (req, res, next) => {
    try {
      const current = requireMenuEditor(res);
      const input = dishTypePatchSchema.parse(req.body) as DishTypePatchInput;
      const existing = database.sqlite.prepare('SELECT id, name, display_order AS displayOrder, version FROM dish_types WHERE id = ? AND family_id = ?').get(req.params.dishTypeId, current.familyId) as { id: string; name: string; displayOrder: number; version: number } | undefined;
      if (!existing) throw new AppError(404, 'NOT_FOUND', '菜品类型不存在');
      const name = input.name ?? existing.name;
      const displayOrder = input.displayOrder ?? existing.displayOrder;
      const result = database.sqlite.transaction(() => {
        const now = nowUtc();
        const update = database.sqlite.prepare('UPDATE dish_types SET name = ?, display_order = ?, version = version + 1, updated_at = ? WHERE id = ? AND family_id = ? AND version = ?').run(name, displayOrder, now, existing.id, current.familyId, input.version);
        if (update.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '菜品类型已被更新，请刷新后重试');
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `更新了类型“${name}”`, entityType: 'DISH_TYPE', entityId: existing.id, dedupeKey: `dish-type:${current.familyId}:${existing.id}:${input.version + 1}`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_TYPE_UPDATED', entityType: 'DISH_TYPE', entityId: existing.id, summary: { version: input.version + 1, displayOrder }, requestId: String(res.locals.requestId), now });
        return { ...existing, name, displayOrder, version: input.version + 1 };
      })();
      respond(res, result);
    } catch (error) {
      next(error);
    }
  });

  for (const action of ['activate', 'deactivate'] as const) {
    router.post(`/dish-types/:dishTypeId/${action}`, authenticated, (req, res, next) => {
      try {
        const current = requireMenuEditor(res);
        const dishTypeId = String(req.params.dishTypeId);
        const input = dishTypeActionSchema.parse(req.body);
        const status = action === 'activate' ? 'ACTIVE' : 'INACTIVE';
        const result = database.sqlite.transaction(() => {
          const now = nowUtc();
          const update = database.sqlite.prepare('UPDATE dish_types SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND family_id = ? AND version = ?').run(status, now, dishTypeId, current.familyId, input.version);
          if (update.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '菜品类型已被更新，请刷新后重试');
          notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `${status === 'ACTIVE' ? '启用了' : '停用了'}一个菜品类型`, entityType: 'DISH_TYPE', entityId: dishTypeId, dedupeKey: `dish-type:${current.familyId}:${dishTypeId}:${input.version + 1}`, now, recipientRole: 'MEMBER' });
          writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: status === 'ACTIVE' ? 'DISH_TYPE_ACTIVATED' : 'DISH_TYPE_DEACTIVATED', entityType: 'DISH_TYPE', entityId: dishTypeId, summary: { status, version: input.version + 1 }, requestId: String(res.locals.requestId), now });
          return { id: dishTypeId, status, version: input.version + 1 };
        })();
        respond(res, result);
      } catch (error) {
        next(error);
      }
    });
  }

  return router;
}
