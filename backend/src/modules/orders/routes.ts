import { Router as createRouter, type Response, type Router } from 'express';
import { createHash } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { pathParam } from '../../lib/http.js';
import { createUlid } from '../../lib/ids.js';
import { businessDateWindow, nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';
import { notifyFamily, writeAuditLog } from '../notifications/service.js';
import { orderCancelSchema, orderCreateSchema, orderPatchSchema, orderStatusSchema, type OrderCreateInput, type OrderPatchInput, type OrderStatusInput } from './schema.js';

const mealTypeSet = new Set(['breakfast', 'lunch', 'dinner']);
const statusSet = new Set(['SUBMITTED', 'SERVED', 'COMPLETED', 'CANCELLED', 'CHANGE_REQUIRED']);

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }
function parseJson(value: string): unknown { try { return JSON.parse(value); } catch { return []; } }
function requestHash(body: unknown): string { return createHash('sha256').update(JSON.stringify(body)).digest('hex'); }
function localCutoff(date: string, mealType: string, database: DatabaseHandle, familyId: string): Date {
  const row = database.sqlite.prepare('SELECT cutoff_time AS cutoffTime FROM meal_settings WHERE family_id = ? AND meal_type = ?').get(familyId, mealType) as { cutoffTime: string } | undefined;
  if (!row) throw new AppError(500, 'INTERNAL_SERVER_ERROR', '餐次配置不存在');
  return new Date(`${date}T${row.cutoffTime}:00+08:00`);
}

function assertDateAndCutoff(input: { date: string; mealType: string }, current: MemberSession, database: DatabaseHandle, allowAdminOverride: boolean): void {
  if (!mealTypeSet.has(input.mealType)) throw new AppError(400, 'VALIDATION_ERROR', '餐次参数无效');
  if (!businessDateWindow().includes(input.date)) throw new AppError(422, 'DATE_OUT_OF_RANGE', '只能操作今天及未来 3 天的订单');
  if (new Date() >= localCutoff(input.date, input.mealType, database, current.familyId) && !allowAdminOverride) throw new AppError(422, 'CUTOFF_PASSED', '当前餐次已过截止时间');
}

function ensureAdminOverride(current: MemberSession, override: { reason: string } | null | undefined): void {
  if (current.role === 'ADMIN' && !override?.reason) throw new AppError(422, 'VALIDATION_ERROR', '管理员代操作必须填写原因');
}

function fetchOrder(database: DatabaseHandle, familyId: string, orderId: string): Record<string, unknown> | undefined {
  const order = database.sqlite.prepare(`SELECT id, family_id AS familyId, member_id AS memberId, order_date AS date, meal_type AS mealType, status, note, expected_at AS expectedAt, version, submitted_at AS submittedAt, completed_at AS completedAt, cancelled_at AS cancelledAt, created_at AS createdAt, updated_at AS updatedAt FROM orders WHERE id = ? AND family_id = ?`).get(orderId, familyId) as Record<string, unknown> | undefined;
  if (!order) return undefined;
  const items = database.sqlite.prepare('SELECT id, dish_id AS dishId, quantity, serving, selected_options_json AS selectedOptionsJson, snapshot_json AS snapshotJson, display_order AS displayOrder FROM order_items WHERE order_id = ? ORDER BY display_order ASC').all(orderId) as Array<Record<string, unknown>>;
  const logs = database.sqlite.prepare('SELECT id, actor_member_id AS actorMemberId, from_status AS fromStatus, to_status AS toStatus, reason, created_at AS createdAt FROM order_status_logs WHERE order_id = ? ORDER BY created_at ASC').all(orderId);
  const review = database.sqlite.prepare('SELECT id, taste_score AS tasteScore, satiety, eat_again AS eatAgain, comment, created_at AS createdAt, updated_at AS updatedAt FROM meal_reviews WHERE order_id = ?').get(orderId) as Record<string, unknown> | undefined;
  return { ...order, items: items.map((item) => ({ ...item, selectedOptions: parseJson(String(item.selectedOptionsJson)), snapshot: parseJson(String(item.snapshotJson)) })), logs, review: review ? { ...review, eatAgain: Boolean(review.eatAgain) } : null };
}

function validateDishAndSnapshot(database: DatabaseHandle, familyId: string, mealType: string, input: OrderCreateInput | OrderPatchInput): Array<Record<string, unknown>> {
  const snapshots: Array<Record<string, unknown>> = [];
  for (const item of input.items) {
    const dish = database.sqlite.prepare(`SELECT d.id, d.name, d.image_url AS imageUrl, d.description, d.ingredients_json AS ingredientsJson, d.taste_tags_json AS tasteTagsJson, d.nutrition_tags_json AS nutritionTagsJson, d.applicable_meals_json AS applicableMealsJson, d.options_json AS optionsJson FROM dishes d WHERE d.id = ? AND d.family_id = ? AND d.status = 'ACTIVE'`).get(item.dishId, familyId) as Record<string, unknown> | undefined;
    if (!dish) throw new AppError(422, 'DISH_NOT_AVAILABLE', '存在停用、不存在或不属于当前家庭的菜品');
    const meals = parseJson(String(dish.applicableMealsJson)) as string[];
    if (!meals.includes(mealType)) throw new AppError(422, 'DISH_NOT_AVAILABLE', '菜品不适用当前餐次');
    const options = parseJson(String(dish.optionsJson)) as Array<{ id: string; name: string; type: 'ADD' | 'REMOVE' }>;
    const selectedOptions = item.selectedOptionIds.map((id) => options.find((option) => option.id === id));
    if (selectedOptions.some((option) => !option)) throw new AppError(422, 'DISH_NOT_AVAILABLE', '菜品选项不可用');
    const types = database.sqlite.prepare('SELECT dt.id, dt.name FROM dish_types dt JOIN dish_type_assignments dta ON dta.dish_type_id = dt.id WHERE dta.dish_id = ? ORDER BY dt.display_order, dt.name COLLATE NOCASE').all(item.dishId) as Array<{ id: string; name: string }>;
    snapshots.push({
      name: dish.name,
      imageUrl: dish.imageUrl,
      description: dish.description,
      ingredients: parseJson(String(dish.ingredientsJson)),
      tasteTags: parseJson(String(dish.tasteTagsJson)),
      nutritionTags: parseJson(String(dish.nutritionTagsJson)),
      applicableMeals: meals,
      dishTypes: types,
      quantity: item.quantity,
      serving: item.serving,
      selectedOptions: selectedOptions as Array<{ id: string; name: string; type: 'ADD' | 'REMOVE' }>
    });
  }
  return snapshots;
}

function writeItems(database: DatabaseHandle, orderId: string, input: OrderCreateInput | OrderPatchInput, snapshots: Array<Record<string, unknown>>, now: string): void {
  database.sqlite.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  const insert = database.sqlite.prepare('INSERT INTO order_items (id, order_id, dish_id, quantity, serving, selected_options_json, snapshot_json, display_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  input.items.forEach((item, index) => insert.run(createUlid(), orderId, item.dishId, item.quantity, item.serving, JSON.stringify(item.selectedOptionIds), JSON.stringify(snapshots[index]), index, now, now));
}

function createOrderInTransaction(database: DatabaseHandle, current: MemberSession, input: OrderCreateInput, requestId: string): Record<string, unknown> {
  const allowAdminOverride = current.role === 'ADMIN' && Boolean(input.adminOverride?.reason);
  ensureAdminOverride(current, input.adminOverride);
  assertDateAndCutoff(input, current, database, allowAdminOverride);
  const snapshots = validateDishAndSnapshot(database, current.familyId, input.mealType, input);
  const now = nowUtc();
  const orderId = createUlid();
  const existing = database.sqlite.prepare('SELECT id FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ?').get(current.familyId, input.date, input.mealType);
  if (existing) throw new AppError(409, 'ORDER_ALREADY_EXISTS', '该日期和餐次已经存在订单');
  database.sqlite.prepare('INSERT INTO orders (id, family_id, member_id, order_date, meal_type, status, note, expected_at, version, submitted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, \'SUBMITTED\', ?, ?, 1, ?, ?, ?)').run(orderId, current.familyId, current.id, input.date, input.mealType, input.note, input.expectedAt ?? null, now, now, now);
  writeItems(database, orderId, input, snapshots, now);
  database.sqlite.prepare('INSERT INTO order_status_logs (id, order_id, actor_member_id, from_status, to_status, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), orderId, current.id, null, 'SUBMITTED', input.adminOverride?.reason ?? '', now, now);
  notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'ORDER_SUBMITTED', title: '收到新的点菜', body: `${input.date} ${input.mealType} 已提交`, entityType: 'ORDER', entityId: orderId, dedupeKey: `order-submitted:${orderId}`, now });
  writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_CREATED', entityType: 'ORDER', entityId: orderId, summary: { date: input.date, mealType: input.mealType, itemCount: input.items.length, status: 'SUBMITTED' }, requestId, now });
  return fetchOrder(database, current.familyId, orderId) ?? { id: orderId };
}

export function createOrderRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);

  router.get('/orders', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const conditions = ['o.family_id = ?'];
      const params: Array<string | number> = [current.familyId];
      if (current.role === 'DINER') { conditions.push('o.member_id = ?'); params.push(current.id); }
      if (typeof req.query.date === 'string') { conditions.push('o.order_date = ?'); params.push(req.query.date); }
      if (typeof req.query.mealType === 'string' && mealTypeSet.has(req.query.mealType)) { conditions.push('o.meal_type = ?'); params.push(req.query.mealType); }
      if (typeof req.query.status === 'string' && statusSet.has(req.query.status)) { conditions.push('o.status = ?'); params.push(req.query.status); }
      const rows = database.sqlite.prepare(`SELECT o.id, o.order_date AS date, o.meal_type AS mealType, o.status, o.note, o.expected_at AS expectedAt, o.version, o.submitted_at AS submittedAt, o.completed_at AS completedAt FROM orders o WHERE ${conditions.join(' AND ')} ORDER BY o.order_date DESC, CASE o.meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 ELSE 3 END`).all(...params) as Array<Record<string, unknown>>;
      respond(res, { items: rows, total: rows.length });
    } catch (error) { next(error); }
  });

  router.get('/orders/:orderId', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const orderId = pathParam(req.params.orderId);
      const order = fetchOrder(database, current.familyId, orderId);
      if (!order || (current.role === 'DINER' && order.memberId !== current.id)) throw new AppError(404, 'NOT_FOUND', '订单不存在');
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
      const orderId = pathParam(req.params.orderId);
      const input = orderPatchSchema.parse(req.body) as OrderPatchInput;
      const order = fetchOrder(database, current.familyId, orderId);
      if (!order || (current.role === 'DINER' && order.memberId !== current.id)) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (order.status === 'COMPLETED') throw new AppError(422, 'INVALID_STATUS_TRANSITION', '已完成订单不可修改');
      if (current.role === 'DINER' && !['SUBMITTED', 'CHANGE_REQUIRED'].includes(String(order.status))) throw new AppError(422, 'INVALID_STATUS_TRANSITION', '当前订单状态不可由孕妇修改');
      const allowAdminOverride = current.role === 'ADMIN' && Boolean(input.adminOverride?.reason);
      ensureAdminOverride(current, input.adminOverride);
      assertDateAndCutoff(input, current, database, allowAdminOverride);
      const snapshots = validateDishAndSnapshot(database, current.familyId, input.mealType, input);
      const now = nowUtc();
      database.sqlite.transaction(() => {
        const result = database.sqlite.prepare('UPDATE orders SET order_date = ?, meal_type = ?, note = ?, expected_at = ?, version = version + 1, status = \'SUBMITTED\', updated_at = ? WHERE id = ? AND family_id = ? AND version = ?').run(input.date, input.mealType, input.note, input.expectedAt ?? null, now, orderId, current.familyId, input.version);
        if (result.changes === 0) throw new AppError(409, 'ORDER_VERSION_CONFLICT', '订单已被更新，请刷新后重试');
        writeItems(database, orderId, input, snapshots, now);
        database.sqlite.prepare('INSERT INTO order_status_logs (id, order_id, actor_member_id, from_status, to_status, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), orderId, current.id, String(order.status), 'SUBMITTED', input.adminOverride?.reason ?? '', now, now);
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'ORDER_MODIFIED', title: '订单内容已更新', body: `${String(input.date)} ${String(input.mealType)} 的点菜内容已更新`, entityType: 'ORDER', entityId: orderId, dedupeKey: `order-modified:${orderId}:${input.version + 1}`, now });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_MODIFIED', entityType: 'ORDER', entityId: orderId, summary: { date: input.date, mealType: input.mealType, itemCount: input.items.length, version: input.version + 1, reasonProvided: Boolean(input.adminOverride?.reason) }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, orderId));
    } catch (error) { next(error); }
  });

  router.post('/orders/:orderId/status', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const orderId = pathParam(req.params.orderId);
      if (current.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以更新订单状态');
      const input = orderStatusSchema.parse(req.body) as OrderStatusInput;
      const order = fetchOrder(database, current.familyId, orderId);
      if (!order) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      const from = String(order.status);
      const allowed = (from === 'SUBMITTED' && ['SERVED', 'CHANGE_REQUIRED', 'CANCELLED'].includes(input.targetStatus)) || (from === 'SERVED' && ['COMPLETED', 'SUBMITTED', 'CHANGE_REQUIRED', 'CANCELLED'].includes(input.targetStatus)) || (from === 'CHANGE_REQUIRED' && input.targetStatus === 'SUBMITTED') || (from === 'CANCELLED' && input.targetStatus === 'SUBMITTED');
      if (!allowed) throw new AppError(422, 'INVALID_STATUS_TRANSITION', '订单状态流转不合法');
      if (['CHANGE_REQUIRED', 'CANCELLED', 'SUBMITTED'].includes(input.targetStatus) && !input.reason) throw new AppError(422, 'VALIDATION_ERROR', '状态修正必须填写原因');
      const now = nowUtc();
      database.sqlite.transaction(() => {
        const result = database.sqlite.prepare('UPDATE orders SET status = ?, version = version + 1, completed_at = CASE WHEN ? = \'COMPLETED\' THEN ? ELSE completed_at END, cancelled_at = CASE WHEN ? = \'CANCELLED\' THEN ? WHEN ? = \'SUBMITTED\' THEN NULL ELSE cancelled_at END, updated_at = ? WHERE id = ? AND family_id = ? AND version = ?').run(input.targetStatus, input.targetStatus, now, input.targetStatus, now, input.targetStatus, now, orderId, current.familyId, input.version);
        if (result.changes === 0) throw new AppError(409, 'ORDER_VERSION_CONFLICT', '订单已被更新，请刷新后重试');
        database.sqlite.prepare('INSERT INTO order_status_logs (id, order_id, actor_member_id, from_status, to_status, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), orderId, current.id, from, input.targetStatus, input.reason, now, now);
        const notificationType = input.targetStatus === 'CHANGE_REQUIRED' ? 'CHANGE_REQUIRED' : input.targetStatus === 'CANCELLED' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_CHANGED';
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: notificationType, title: input.targetStatus === 'CHANGE_REQUIRED' ? '订单需要重新点菜' : '订单状态有更新', body: `订单状态：${from} -> ${input.targetStatus}`, entityType: 'ORDER', entityId: orderId, dedupeKey: `order-status:${orderId}:${input.version + 1}:${input.targetStatus}`, now });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_STATUS_CHANGED', entityType: 'ORDER', entityId: orderId, summary: { from, to: input.targetStatus, version: input.version + 1, reasonProvided: Boolean(input.reason) }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, orderId));
    } catch (error) { next(error); }
  });

  router.post('/orders/:orderId/cancel', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const orderId = pathParam(req.params.orderId);
      const input = orderCancelSchema.parse(req.body) as { reason: string; version: number };
      const order = fetchOrder(database, current.familyId, orderId);
      if (!order || (current.role === 'DINER' && order.memberId !== current.id)) throw new AppError(404, 'NOT_FOUND', '订单不存在');
      if (current.role === 'DINER') assertDateAndCutoff({ date: String(order.date), mealType: String(order.mealType) }, current, database, false);
      if (order.status === 'COMPLETED' || order.status === 'CANCELLED') throw new AppError(422, 'INVALID_STATUS_TRANSITION', '当前订单状态不可取消');
      if (current.role === 'DINER' && order.status !== 'SUBMITTED') throw new AppError(422, 'INVALID_STATUS_TRANSITION', '孕妇只能取消待处理订单');
      if (current.role === 'ADMIN' && !input.reason) throw new AppError(422, 'VALIDATION_ERROR', '管理员取消订单必须填写原因');
      const now = nowUtc();
      database.sqlite.transaction(() => {
        const result = database.sqlite.prepare('UPDATE orders SET status = \'CANCELLED\', version = version + 1, cancelled_at = ?, updated_at = ? WHERE id = ? AND family_id = ? AND version = ?').run(now, now, orderId, current.familyId, input.version);
        if (result.changes === 0) throw new AppError(409, 'ORDER_VERSION_CONFLICT', '订单已被更新，请刷新后重试');
        database.sqlite.prepare('INSERT INTO order_status_logs (id, order_id, actor_member_id, from_status, to_status, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), orderId, current.id, String(order.status), 'CANCELLED', input.reason, now, now);
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'ORDER_CANCELLED', title: '订单已取消', body: `${String(order.date)} ${String(order.mealType)} 的订单已取消`, entityType: 'ORDER', entityId: orderId, dedupeKey: `order-status:${orderId}:${input.version + 1}:CANCELLED`, now });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'ORDER_CANCELLED', entityType: 'ORDER', entityId: orderId, summary: { version: input.version + 1, reasonProvided: Boolean(input.reason) }, requestId: String(res.locals.requestId), now });
      })();
      respond(res, fetchOrder(database, current.familyId, orderId));
    } catch (error) { next(error); }
  });

  return router;
}
