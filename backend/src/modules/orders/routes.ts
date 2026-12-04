import { Router as createRouter, type Response, type Router } from 'express';
import { createHash } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { createUlid } from '../../lib/ids.js';
import { businessDate, hasReachedOrderDate, isOrderLocked, isWithinOrderWindow, nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';
import { notifyFamily, writeAuditLog } from '../notifications/service.js';
import { mealResultBatchSchema, mealResultSchema, orderCancelSchema, orderCreateSchema, orderItemSchema, orderPatchSchema, type MealResultInput, type OrderCreateInput, type OrderItemInput, type OrderPatchInput } from './schema.js';

const mealTypeSet = new Set(['breakfast', 'lunch', 'dinner']);
const statusSet = new Set(['PENDING', 'PLACED']);

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }
function parseJson(value: string): unknown { try { return JSON.parse(value); } catch { return []; } }
function requestHash(body: unknown): string { return createHash('sha256').update(JSON.stringify(body)).digest('hex'); }

function assertDateWindow(input: { date: string; mealType: string }): void {
  if (!mealTypeSet.has(input.mealType)) throw new AppError(400, 'VALIDATION_ERROR', '餐次参数无效');
  if (!isWithinOrderWindow(input.date)) throw new AppError(422, 'DATE_OUT_OF_RANGE', '只能操作今天及未来 3 天的订单');
}

/**
 * 家庭共享菜单：同一家庭 + 日期 + 餐次只有一份订单，全家成员都可增减菜品。
 * 因此不再区分「本人订单 / 他人订单」，也不再要求管理员填写代操作原因；
 * 每次变更通过 last_modified_by、order_status_logs 与审计日志留痕。
 */

interface OrderRow {
  id: string;
  memberId: string;
  orderDate: string;
  mealType: string;
  status: string;
  locked: number;
  version: number;
}

function fetchOrder(database: DatabaseHandle, familyId: string, orderId: string): Record<string, unknown> | undefined {
  const order = database.sqlite.prepare(`
    SELECT o.id, o.family_id AS familyId, o.member_id AS memberId, m.nickname AS memberNickname,
      o.order_date AS orderDate, o.meal_type AS mealType, o.status, o.locked,
      o.meal_result AS mealResult, o.meal_result_note AS mealResultNote, o.meal_result_at AS mealResultAt, o.meal_result_by AS mealResultBy,
      o.note, o.version, o.submitted_at AS submittedAt, o.last_modified_at AS lastModifiedAt, o.last_modified_by AS lastModifiedBy,
      lm.nickname AS lastModifiedByNickname,
      o.cancelled_at AS cancelledAt, o.cancel_reason AS cancelReason, o.created_at AS createdAt, o.updated_at AS updatedAt
    FROM orders o
    JOIN members m ON m.id = o.member_id
    LEFT JOIN members lm ON lm.id = o.last_modified_by
    WHERE o.id = ? AND o.family_id = ?
  `).get(orderId, familyId) as Record<string, unknown> | undefined;
  if (!order) return undefined;
  const items = database.sqlite.prepare("SELECT id, dish_id AS dishId, quantity, COALESCE(json_extract(snapshot_json, '$.name'), '') AS dishName, selected_options_json AS selectedOptionsJson, snapshot_json AS snapshotJson, display_order AS displayOrder FROM order_items WHERE order_id = ? ORDER BY display_order ASC").all(orderId) as Array<Record<string, unknown>>;
  const logs = database.sqlite.prepare('SELECT id, actor_member_id AS actorMemberId, event, from_value AS fromValue, to_value AS toValue, reason, created_at AS createdAt FROM order_status_logs WHERE order_id = ? ORDER BY created_at ASC').all(orderId);
  const review = database.sqlite.prepare('SELECT id, taste_score AS tasteScore, satiety, eat_again AS eatAgain, comment, created_at AS createdAt, updated_at AS updatedAt FROM meal_reviews WHERE order_id = ?').get(orderId) as Record<string, unknown> | undefined;
  const orderDate = String(order.orderDate);
  return {
    ...order,
    locked: Boolean(order.locked) || isOrderLocked(orderDate),
    items: items.map((item) => ({ ...item, selectedOptions: parseJson(String(item.selectedOptionsJson)), snapshot: parseJson(String(item.snapshotJson)) })),
    logs,
    review: review ? { ...review, eatAgain: Boolean(review.eatAgain) } : null
  };
}

function validateDishAndSnapshot(database: DatabaseHandle, familyId: string, mealType: string, input: OrderCreateInput | OrderPatchInput): Array<Record<string, unknown>> {
  const snapshots: Array<Record<string, unknown>> = [];
  for (const item of input.items) {
    const dish = database.sqlite.prepare(`
      SELECT d.id, d.name, d.image_id AS imageId, di.relative_path AS imageRelativePath,
        d.description, d.ingredients_json AS ingredientsJson, d.taste_tags_json AS tasteTagsJson, d.nutrition_tags_json AS nutritionTagsJson,
        d.applicable_meals_json AS applicableMealsJson, d.options_json AS optionsJson
      FROM dishes d
      LEFT JOIN dish_images di ON di.id = d.image_id
      WHERE d.id = ? AND d.family_id = ? AND d.status = 'ACTIVE'
    `).get(item.dishId, familyId) as Record<string, unknown> | undefined;
    if (!dish) throw new AppError(422, 'DISH_NOT_AVAILABLE', '存在停用、不存在或不属于当前家庭的菜品');
    const meals = parseJson(String(dish.applicableMealsJson)) as string[];
    if (!meals.includes(mealType)) throw new AppError(422, 'DISH_NOT_AVAILABLE', '菜品不适用当前餐次');
    const options = parseJson(String(dish.optionsJson)) as Array<{ id: string; name: string; type: 'ADD' | 'REMOVE' }>;
    const selectedOptions = item.selectedOptionIds.map((id) => options.find((option) => option.id === id));
    if (selectedOptions.some((option) => !option)) throw new AppError(422, 'DISH_NOT_AVAILABLE', '菜品选项不可用');
    const types = database.sqlite.prepare('SELECT dt.id, dt.name FROM dish_types dt JOIN dish_type_assignments dta ON dta.dish_type_id = dt.id WHERE dta.dish_id = ? ORDER BY dt.display_order, dt.name COLLATE NOCASE').all(item.dishId) as Array<{ id: string; name: string }>;
    snapshots.push({
      name: dish.name,
      imageUrl: dish.imageRelativePath ? `/uploads/${String(dish.imageRelativePath)}` : null,
      description: dish.description,
      ingredients: parseJson(String(dish.ingredientsJson)),
      tasteTags: parseJson(String(dish.tasteTagsJson)),
      nutritionTags: parseJson(String(dish.nutritionTagsJson)),
      applicableMeals: meals,
      dishTypes: types,
      quantity: item.quantity,
      selectedOptions: selectedOptions as Array<{ id: string; name: string; type: 'ADD' | 'REMOVE' }>
    });
  }
  return snapshots;
}

function writeItems(database: DatabaseHandle, orderId: string, input: OrderCreateInput | OrderPatchInput, snapshots: Array<Record<string, unknown>>, now: string): void {
  database.sqlite.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  const insert = database.sqlite.prepare('INSERT INTO order_items (id, order_id, dish_id, quantity, selected_options_json, snapshot_json, display_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  input.items.forEach((item, index) => insert.run(createUlid(), orderId, item.dishId, item.quantity, JSON.stringify(item.selectedOptionIds), JSON.stringify(snapshots[index]), index, now, now));
}

function writeStatusLog(database: DatabaseHandle, orderId: string, actorMemberId: string, event: 'SUBMIT' | 'MODIFY' | 'CANCEL' | 'LOCK' | 'MEAL_RESULT', fromValue: string | null, toValue: string, reason: string, now: string): void {
  database.sqlite.prepare('INSERT INTO order_status_logs (id, order_id, actor_member_id, event, from_value, to_value, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), orderId, actorMemberId, event, fromValue, toValue, reason, now);
}

function createOrderInTransaction(database: DatabaseHandle, current: MemberSession, input: OrderCreateInput, requestId: string): Record<string, unknown> {
  // 创建订单永远是「为自己下单」（接口不支持指定 memberId），因此不校验代操作原因；
  // 只有管理员代改 / 代取消**他人**订单才要求原因（见 PATCH 与 cancel 的条件校验）。
  // 修复：旧实现在此处无条件校验，导致管理员为自己点菜直接 422。
  assertDateWindow(input);
  const snapshots = validateDishAndSnapshot(database, current.familyId, input.mealType, input);
  const now = nowUtc();
  const existing = database.sqlite.prepare('SELECT id, status, version FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ?').get(current.familyId, input.date, input.mealType) as { id: string; status: string; version: number } | undefined;
  if (existing && existing.status === 'PLACED') throw new AppError(409, 'ORDER_ALREADY_EXISTS', '该日期和餐次已经存在订单');
  const orderId = existing?.id ?? createUlid();
  if (existing) {
    database.sqlite.prepare(`
      UPDATE orders
      SET member_id = ?, note = ?, status = 'PLACED', locked = 0, meal_result = NULL, meal_result_note = NULL, meal_result_at = NULL, meal_result_by = NULL,
        version = version + 1, submitted_at = ?, last_modified_at = ?, last_modified_by = ?, cancelled_at = NULL, cancel_reason = NULL, updated_at = ?
      WHERE id = ? AND family_id = ? AND status = 'PENDING'
    `).run(current.id, input.note, now, now, current.id, now, orderId, current.familyId);
    writeItems(database, orderId, input, snapshots, now);
    writeStatusLog(database, orderId, current.id, 'SUBMIT', 'PENDING', 'PLACED', input.adminOverride?.reason ?? '', now);
  } else {
    database.sqlite.prepare(`
      INSERT INTO orders (id, family_id, member_id, order_date, meal_type, status, locked, note, version, submitted_at, last_modified_at, last_modified_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'PLACED', 0, ?, 1, ?, ?, ?, ?, ?)
    `).run(orderId, current.familyId, current.id, input.date, input.mealType, input.note, now, now, current.id, now, now);
    writeItems(database, orderId, input, snapshots, now);
    writeStatusLog(database, orderId, current.id, 'SUBMIT', null, 'PLACED', input.adminOverride?.reason ?? '', now);
  }
  notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'ORDER_SUBMITTED', title: '收到新的点菜', body: `${input.date} ${input.mealType} 已提交`, entityType: 'ORDER', entityId: orderId, dedupeKey: `order-submitted:${orderId}:${existing ? existing.version + 1 : 1}`, now });
  writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_CREATED', entityType: 'ORDER', entityId: orderId, summary: { date: input.date, mealType: input.mealType, itemCount: input.items.length, status: 'PLACED', reused: Boolean(existing) }, requestId, now });
  return fetchOrder(database, current.familyId, orderId) ?? { id: orderId };
}

function markMealResult(database: DatabaseHandle, current: MemberSession, orderId: string, input: MealResultInput, requestId: string): Record<string, unknown> {
  const order = database.sqlite.prepare('SELECT id, member_id AS memberId, order_date AS orderDate, meal_type AS mealType, status, locked, meal_result AS mealResult, version FROM orders WHERE id = ? AND family_id = ?').get(orderId, current.familyId) as (OrderRow & { memberId: string; mealResult: string | null }) | undefined;
  if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
  if (order.status !== 'PLACED') throw new AppError(422, 'VALIDATION_ERROR', '订单已取消，不能标记用餐结果');
  // 用餐结果在订单日当天即可标记（与锁定无关）：锁定只约束订单内容/备注/状态
  if (!hasReachedOrderDate(order.orderDate)) throw new AppError(422, 'VALIDATION_ERROR', '订单日未到，暂不能标记用餐结果');
  if (order.mealResult) throw new AppError(422, 'MEAL_RESULT_ALREADY_SET', '用餐结果已被标记，不能重复提交');
  const now = nowUtc();
  database.sqlite.transaction(() => {
    const result = database.sqlite.prepare(`
      UPDATE orders
      SET meal_result = ?, meal_result_note = ?, meal_result_at = ?, meal_result_by = ?, version = version + 1, last_modified_at = ?, last_modified_by = ?, updated_at = ?
      WHERE id = ? AND family_id = ? AND meal_result IS NULL
    `).run(input.result, input.note ?? null, now, current.id, now, current.id, now, order.id, current.familyId);
    if (result.changes === 0) throw new AppError(422, 'MEAL_RESULT_ALREADY_SET', '用餐结果已被标记，不能重复提交');
    writeStatusLog(database, order.id, current.id, 'MEAL_RESULT', null, input.result, input.note ?? '', now);
    notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'MEAL_RESULT_MARKED', title: '用餐结果已标记', body: `${order.orderDate} ${order.mealType} 的订单已标记为${input.result === 'EATEN' ? '已用餐' : '未用餐'}`, entityType: 'ORDER', entityId: order.id, dedupeKey: `meal-result:${current.familyId}:${order.id}:${input.result}`, now, recipientMemberId: order.memberId });
    writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_MEAL_RESULT_MARKED', entityType: 'ORDER', entityId: order.id, summary: { result: input.result, noteProvided: Boolean(input.note) }, requestId, now });
  })();
  return fetchOrder(database, current.familyId, order.id) ?? { id: order.id };
}

export function createOrderRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);

  router.get('/orders', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const conditions = ['o.family_id = ?'];
      const params: Array<string | number> = [current.familyId];
      // 家庭共享菜单：默认返回全家的订单（成员之间相互可见）；mine=1 时只看我提交的
      if (req.query.mine === '1') { conditions.push('o.member_id = ?'); params.push(current.id); }
      if (typeof req.query.date === 'string' && req.query.date) { conditions.push('o.order_date = ?'); params.push(req.query.date); }
      if (typeof req.query.mealType === 'string' && mealTypeSet.has(req.query.mealType)) { conditions.push('o.meal_type = ?'); params.push(req.query.mealType); }
      if (typeof req.query.status === 'string' && statusSet.has(req.query.status)) { conditions.push('o.status = ?'); params.push(req.query.status); }
      if (typeof req.query.keyword === 'string' && req.query.keyword.trim()) {
        conditions.push('EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.snapshot_json LIKE ?)');
        params.push(`%${req.query.keyword.trim()}%`);
      }
      const rows = database.sqlite.prepare(`
        SELECT o.id, o.order_date AS orderDate, o.meal_type AS mealType, o.status, o.locked, o.member_id AS memberId, m.nickname AS memberNickname,
          o.meal_result AS mealResult, o.version, o.submitted_at AS submittedAt, o.last_modified_at AS lastModifiedAt,
          lm.nickname AS lastModifiedByNickname, o.cancelled_at AS cancelledAt,
          (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS itemCount,
          (SELECT group_concat(json_extract(oi.snapshot_json, '$.name'), '、') FROM order_items oi WHERE oi.order_id = o.id) AS dishNames
        FROM orders o JOIN members m ON m.id = o.member_id
        LEFT JOIN members lm ON lm.id = o.last_modified_by
        WHERE ${conditions.join(' AND ')}
        ORDER BY o.order_date DESC, CASE o.meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 ELSE 3 END
      `).all(...params) as Array<{ id: string; orderDate: string; mealType: string; status: string; locked: number; memberId: string; memberNickname: string; mealResult: string | null; version: number; submittedAt: string | null; lastModifiedAt: string | null; lastModifiedByNickname: string | null; cancelledAt: string | null }>;
      respond(res, {
        items: rows.map((row) => ({ ...row, locked: Boolean(row.locked) || isOrderLocked(row.orderDate) })),
        total: rows.length
      });
    } catch (error) { next(error); }
  });

  router.get('/orders/:orderId', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const order = fetchOrder(database, current.familyId, String(req.params.orderId));
      if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      respond(res, order);
    } catch (error) { next(error); }
  });

  router.post('/orders', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const input = orderCreateSchema.parse(req.body) as OrderCreateInput;
      const idempotencyKey = req.header('Idempotency-Key');
      if (!idempotencyKey || idempotencyKey.length > 100) throw new AppError(400, 'VALIDATION_ERROR', '创建订单必须提供 Idempotency-Key');
      const hash = requestHash(input);
      const result = database.sqlite.transaction(() => {
        const existing = database.sqlite.prepare('SELECT request_hash AS requestHash, response_status AS responseStatus, response_json AS responseJson, expires_at AS expiresAt FROM idempotency_keys WHERE member_id = ? AND key = ?').get(current.id, idempotencyKey) as { requestHash: string; responseStatus: number; responseJson: string; expiresAt: string } | undefined;
        if (existing && existing.expiresAt > nowUtc()) {
          if (existing.requestHash !== hash) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', '幂等键已经用于另一请求');
          return { replay: true, responseStatus: existing.responseStatus, response: JSON.parse(existing.responseJson) as unknown };
        }
        const order = createOrderInTransaction(database, current, input, String(res.locals.requestId));
        const response = { data: order, meta: { requestId: res.locals.requestId } };
        const now = nowUtc();
        database.sqlite.prepare('INSERT OR REPLACE INTO idempotency_keys (id, member_id, key, request_hash, response_status, response_json, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), current.id, idempotencyKey, hash, 201, JSON.stringify(response), new Date(Date.now() + 86400000).toISOString(), now, now);
        return { replay: false, responseStatus: 201, response };
      })();
      res.status(result.responseStatus).json(result.response);
    } catch (error) { next(error); }
  });

  router.patch('/orders/:orderId', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const input = orderPatchSchema.parse(req.body) as OrderPatchInput;
      const order = database.sqlite.prepare('SELECT id, member_id AS memberId, order_date AS orderDate, meal_type AS mealType, status, locked, version FROM orders WHERE id = ? AND family_id = ?').get(req.params.orderId, current.familyId) as (OrderRow & { memberId: string }) | undefined;
      if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (order.status !== 'PLACED') throw new AppError(422, 'VALIDATION_ERROR', '订单已取消，请重新点菜');
      if (order.locked || isOrderLocked(order.orderDate)) throw new AppError(422, 'ORDER_LOCKED', '订单日已到，订单已锁定，不能修改');
      assertDateWindow(input);
      if (input.date !== order.orderDate || input.mealType !== order.mealType) {
        const conflict = database.sqlite.prepare("SELECT id FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ? AND status = 'PLACED' AND id <> ?").get(current.familyId, input.date, input.mealType, order.id);
        if (conflict) throw new AppError(409, 'ORDER_ALREADY_EXISTS', '该日期和餐次已经存在订单');
      }
      const snapshots = validateDishAndSnapshot(database, current.familyId, input.mealType, input);
      const now = nowUtc();
      const today = businessDate();
      database.sqlite.transaction(() => {
        const result = database.sqlite.prepare(`
          UPDATE orders
          SET order_date = ?, meal_type = ?, note = ?, status = 'PLACED', version = version + 1, last_modified_at = ?, last_modified_by = ?, updated_at = ?
          -- 订单日当天（含）仍可修改；订单日已过才拒绝（与 isOrderLocked 语义一致）
          WHERE id = ? AND family_id = ? AND version = ? AND locked = 0 AND order_date >= ?
        `).run(input.date, input.mealType, input.note, now, current.id, now, order.id, current.familyId, input.version, today);
        if (result.changes === 0) {
          const latest = database.sqlite.prepare('SELECT locked, order_date AS orderDate, version FROM orders WHERE id = ?').get(order.id) as { locked: number; orderDate: string; version: number } | undefined;
          if (latest && (latest.locked || isOrderLocked(latest.orderDate))) throw new AppError(422, 'ORDER_LOCKED', '订单日已到，订单已锁定，不能修改');
          throw new AppError(409, 'ORDER_VERSION_CONFLICT', '订单已被更新，请刷新后重试');
        }
        writeItems(database, order.id, input, snapshots, now);
        writeStatusLog(database, order.id, current.id, 'MODIFY', 'PLACED', 'PLACED', input.adminOverride?.reason ?? '', now);
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'ORDER_MODIFIED', title: '订单内容已更新', body: `${input.date} ${input.mealType} 的点菜内容已更新`, entityType: 'ORDER', entityId: order.id, dedupeKey: `order-modified:${order.id}:${input.version + 1}`, now });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_MODIFIED', entityType: 'ORDER', entityId: order.id, summary: { date: input.date, mealType: input.mealType, itemCount: input.items.length, version: input.version + 1, reasonProvided: Boolean(input.adminOverride?.reason) }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, order.id));
    } catch (error) { next(error); }
  });

  router.post('/orders/:orderId/cancel', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const input = orderCancelSchema.parse(req.body) as { reason: string; version: number };
      const order = database.sqlite.prepare('SELECT id, member_id AS memberId, order_date AS orderDate, meal_type AS mealType, status, locked, version FROM orders WHERE id = ? AND family_id = ?').get(req.params.orderId, current.familyId) as (OrderRow & { memberId: string }) | undefined;
      if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (order.status !== 'PLACED') throw new AppError(422, 'VALIDATION_ERROR', '订单已取消');
      if (order.locked || isOrderLocked(order.orderDate)) throw new AppError(422, 'ORDER_LOCKED', '订单日已到，订单已锁定，不能取消');
      const now = nowUtc();
      const today = businessDate();
      database.sqlite.transaction(() => {
        const result = database.sqlite.prepare(`
          UPDATE orders
          SET status = 'PENDING', cancelled_at = ?, cancel_reason = ?, version = version + 1, last_modified_at = ?, last_modified_by = ?, updated_at = ?
          -- 订单日当天（含）仍可取消；订单日已过才拒绝（与 isOrderLocked 语义一致）
          WHERE id = ? AND family_id = ? AND version = ? AND locked = 0 AND order_date >= ?
        `).run(now, input.reason, now, current.id, now, order.id, current.familyId, input.version, today);
        if (result.changes === 0) {
          const latest = database.sqlite.prepare('SELECT locked, order_date AS orderDate, version FROM orders WHERE id = ?').get(order.id) as { locked: number; orderDate: string; version: number } | undefined;
          if (latest && (latest.locked || isOrderLocked(latest.orderDate))) throw new AppError(422, 'ORDER_LOCKED', '订单日已到，订单已锁定，不能取消');
          throw new AppError(409, 'ORDER_VERSION_CONFLICT', '订单已被更新，请刷新后重试');
        }
        writeStatusLog(database, order.id, current.id, 'CANCEL', 'PLACED', 'PENDING', input.reason, now);
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'ORDER_CANCELLED', title: '订单已取消', body: `${order.orderDate} ${order.mealType} 的订单已取消`, entityType: 'ORDER', entityId: order.id, dedupeKey: `order-cancelled:${order.id}:${input.version + 1}`, now });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_CANCELLED', entityType: 'ORDER', entityId: order.id, summary: { version: input.version + 1, reasonProvided: Boolean(input.reason) }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, order.id));
    } catch (error) { next(error); }
  });

  /**
   * 家庭共享菜单 · 加一道菜（增量操作）。
   * 刻意不使用 version 乐观锁：本操作只追加/累加单行，服务端事务内读最新状态，
   * 天然并发安全；若改用全量 PATCH，两位家人同时加菜会互相覆盖。
   */
  router.post('/orders/:orderId/items', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const input = orderItemSchema.parse(req.body) as OrderItemInput;
      const order = database.sqlite.prepare('SELECT id, order_date AS orderDate, meal_type AS mealType, status, locked, version FROM orders WHERE id = ? AND family_id = ?').get(String(req.params.orderId), current.familyId) as OrderRow | undefined;
      if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (order.status !== 'PLACED') throw new AppError(422, 'VALIDATION_ERROR', '订单已取消，请重新点菜');
      if (order.locked || isOrderLocked(order.orderDate)) throw new AppError(422, 'ORDER_LOCKED', '订单日已到，菜单已锁定，不能加菜');
      assertDateWindow({ date: order.orderDate, mealType: order.mealType });
      const snapshots = validateDishAndSnapshot(database, current.familyId, order.mealType, { items: [input] } as unknown as OrderCreateInput);
      const dishName = String((snapshots[0] as { name: string }).name);
      const now = nowUtc();
      database.sqlite.transaction(() => {
        const existing = database.sqlite.prepare('SELECT id, quantity, selected_options_json AS selectedOptionsJson FROM order_items WHERE order_id = ? AND dish_id = ?').all(order.id, input.dishId) as Array<{ id: string; quantity: number; selectedOptionsJson: string }>;
        const signature = (ids: string[]) => [...ids].sort().join('|');
        const same = existing.find((row) => signature((parseJson(String(row.selectedOptionsJson)) as string[]) ?? []) === signature(input.selectedOptionIds));
        if (same) {
          // 同一道菜（选项一致）再加一份 = 累加数量，上限与 orderItemSchema 保持一致
          if (same.quantity + input.quantity > 5) throw new AppError(422, 'VALIDATION_ERROR', `${dishName} 最多 5 份`);
          database.sqlite.prepare('UPDATE order_items SET quantity = ?, updated_at = ? WHERE id = ?').run(same.quantity + input.quantity, now, same.id);
        } else {
          const total = (database.sqlite.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ?').get(order.id) as { c: number }).c;
          if (total >= 20) throw new AppError(422, 'VALIDATION_ERROR', '一份菜单最多 20 道菜，请先删除一些再添加');
          database.sqlite.prepare('INSERT INTO order_items (id, order_id, dish_id, quantity, selected_options_json, snapshot_json, display_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), order.id, input.dishId, input.quantity, JSON.stringify(input.selectedOptionIds), JSON.stringify(snapshots[0]), total, now, now);
        }
        database.sqlite.prepare('UPDATE orders SET version = version + 1, last_modified_at = ?, last_modified_by = ?, updated_at = ? WHERE id = ?').run(now, current.id, now, order.id);
        writeStatusLog(database, order.id, current.id, 'MODIFY', 'PLACED', 'PLACED', `加入 ${dishName} × ${input.quantity}`, now);
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_ITEM_ADDED', entityType: 'ORDER', entityId: order.id, summary: { dishId: input.dishId, quantity: input.quantity, version: order.version + 1 }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, order.id));
    } catch (error) { next(error); }
  });

  /**
   * 家庭共享菜单 · 删一道菜（增量操作）。
   * 至少保留一道菜（PRD：每笔订单至少选择 1 个菜品）；如需清空请走取消订单流程。
   */
  router.delete('/orders/:orderId/items/:itemId', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const order = database.sqlite.prepare('SELECT id, order_date AS orderDate, meal_type AS mealType, status, locked, version FROM orders WHERE id = ? AND family_id = ?').get(String(req.params.orderId), current.familyId) as OrderRow | undefined;
      if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (order.status !== 'PLACED') throw new AppError(422, 'VALIDATION_ERROR', '订单已取消');
      if (order.locked || isOrderLocked(order.orderDate)) throw new AppError(422, 'ORDER_LOCKED', '订单日已到，菜单已锁定，不能删除菜品');
      const item = database.sqlite.prepare('SELECT id, snapshot_json AS snapshotJson FROM order_items WHERE id = ? AND order_id = ?').get(String(req.params.itemId), order.id) as { id: string; snapshotJson: string } | undefined;
      if (!item) throw new AppError(404, 'NOT_FOUND', '这道菜已不在菜单中（可能已被家人删除）');
      const total = (database.sqlite.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ?').get(order.id) as { c: number }).c;
      if (total <= 1) throw new AppError(422, 'VALIDATION_ERROR', '菜单至少保留一道菜；如需清空请取消订单');
      const now = nowUtc();
      const dishName = String((parseJson(String(item.snapshotJson)) as { name?: string }).name ?? '菜品');
      database.sqlite.transaction(() => {
        database.sqlite.prepare('DELETE FROM order_items WHERE id = ?').run(item.id);
        database.sqlite.prepare('UPDATE orders SET version = version + 1, last_modified_at = ?, last_modified_by = ?, updated_at = ? WHERE id = ?').run(now, current.id, now, order.id);
        writeStatusLog(database, order.id, current.id, 'MODIFY', 'PLACED', 'PLACED', `移除 ${dishName}`, now);
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_ITEM_REMOVED', entityType: 'ORDER', entityId: order.id, summary: { itemId: item.id, version: order.version + 1 }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, order.id));
    } catch (error) { next(error); }
  });

  router.post('/orders/:orderId/meal-result', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      if (current.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以标记用餐结果');
      const input = mealResultSchema.parse(req.body) as MealResultInput;
      respond(res, markMealResult(database, current, String(req.params.orderId), input, String(res.locals.requestId)));
    } catch (error) { next(error); }
  });

  router.patch('/orders/batch/meal-result', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      if (current.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以标记用餐结果');
      const input = mealResultBatchSchema.parse(req.body);
      const results = input.orderIds.map((orderId) => {
        try {
          const order = markMealResult(database, current, orderId, { result: input.result, note: input.note }, String(res.locals.requestId));
          return { orderId, ok: true, order };
        } catch (error) {
          if (error instanceof AppError) return { orderId, ok: false, error: { code: error.code, message: error.message } };
          throw error;
        }
      });
      respond(res, { results });
    } catch (error) { next(error); }
  });

  return router;
}
