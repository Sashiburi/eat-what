import { Router as createRouter, type Response, type Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { createUlid } from '../../lib/ids.js';
import { nowUtc } from '../../lib/time.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { requireMember, type MemberSession } from '../auth/routes.js';
import { notifyFamily, writeAuditLog } from '../notifications/service.js';
import { dishActionSchema, dishCreateSchema, dishPatchSchema, type DishCreateInput, type DishPatchInput } from './schema.js';

function currentMember(res: Response): MemberSession { return res.locals.member as MemberSession; }
function isMenuEditor(current: MemberSession): boolean { return current.role === 'ADMIN' || current.canEditMenu; }
function menuEditor(res: Response): MemberSession {
  const current = currentMember(res);
  if (!isMenuEditor(current)) throw new AppError(403, 'FORBIDDEN', '需要管理员或菜单编辑权限');
  return current;
}
function respond(res: Response, data: unknown, status = 200): void { res.status(status).json({ data, meta: { requestId: res.locals.requestId } }); }
function parseJson(value: string, fallback: unknown[] = []): unknown { try { return JSON.parse(value); } catch { return fallback; } }

function validateImage(database: DatabaseHandle, familyId: string, imageId: string | null): void {
  if (!imageId) return;
  const image = database.sqlite.prepare('SELECT id FROM dish_images WHERE id = ? AND family_id = ?').get(imageId, familyId);
  if (!image) throw new AppError(422, 'IMAGE_NOT_AVAILABLE', '图片不存在或不属于当前家庭');
}

function fetchDish(database: DatabaseHandle, familyId: string, dishId: string, includeInactiveTypes = false): Record<string, unknown> | undefined {
  const row = database.sqlite.prepare(`
    SELECT d.id, d.family_id AS familyId, d.name, d.image_id AS imageId,
      di.relative_path AS imageRelativePath,
      d.description, d.ingredients_json AS ingredientsJson, d.taste_tags_json AS tasteTagsJson, d.nutrition_tags_json AS nutritionTagsJson,
      d.applicable_meals_json AS applicableMealsJson, d.options_json AS optionsJson, d.prep_minutes AS prepMinutes,
      d.display_order AS displayOrder, d.recommended, d.status, d.admin_note AS adminNote, d.version,
      d.created_at AS createdAt, d.updated_at AS updatedAt
    FROM dishes d
    LEFT JOIN dish_images di ON di.id = d.image_id
    WHERE d.id = ? AND d.family_id = ?
  `).get(dishId, familyId) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  const types = database.sqlite.prepare(`SELECT dt.id, dt.name FROM dish_types dt JOIN dish_type_assignments dta ON dta.dish_type_id = dt.id WHERE dta.dish_id = ? ${includeInactiveTypes ? '' : "AND dt.status = 'ACTIVE'"} ORDER BY dt.display_order, dt.name COLLATE NOCASE`).all(dishId) as Array<{ id: string; name: string }>;
  const imageRelativePath = row.imageRelativePath as string | null;
  return {
    ...row,
    imageRelativePath: undefined,
    imageUrl: imageRelativePath ? `/uploads/${imageRelativePath}` : null,
    ingredients: parseJson(String(row.ingredientsJson)),
    tasteTags: parseJson(String(row.tasteTagsJson)),
    nutritionTags: parseJson(String(row.nutritionTagsJson)),
    applicableMeals: parseJson(String(row.applicableMealsJson)),
    options: parseJson(String(row.optionsJson)),
    recommended: Boolean(row.recommended),
    dishTypes: types
  };
}

function validateTypes(database: DatabaseHandle, familyId: string, typeIds: string[]): void {
  const placeholders = typeIds.map(() => '?').join(',');
  const rows = database.sqlite.prepare(`SELECT id FROM dish_types WHERE family_id = ? AND status = 'ACTIVE' AND id IN (${placeholders})`).all(familyId, ...typeIds) as Array<{ id: string }>;
  if (rows.length !== typeIds.length) throw new AppError(422, 'DISH_TYPE_NOT_AVAILABLE', '菜品类型不存在、已停用或不属于当前家庭');
}

function adjustImageReference(database: DatabaseHandle, familyId: string, imageId: string | null, delta: 1 | -1): void {
  if (!imageId) return;
  if (delta === 1) {
    database.sqlite.prepare('UPDATE dish_images SET reference_count = reference_count + 1 WHERE id = ? AND family_id = ?').run(imageId, familyId);
  } else {
    database.sqlite.prepare('UPDATE dish_images SET reference_count = reference_count - 1 WHERE id = ? AND family_id = ? AND reference_count > 0').run(imageId, familyId);
  }
}

function writeDish(database: DatabaseHandle, familyId: string, input: DishCreateInput | DishPatchInput, dishId: string, version?: number): Record<string, unknown> {
  const old = version === undefined ? undefined : fetchDish(database, familyId, dishId, true);
  if (version !== undefined && !old) throw new AppError(404, 'NOT_FOUND', '菜品不存在');
  const previous = old ?? {};
  const value = {
    name: input.name ?? String(previous.name ?? ''),
    imageId: input.imageId === undefined ? (previous.imageId as string | null | undefined) ?? null : input.imageId,
    description: input.description ?? String(previous.description ?? ''),
    ingredients: input.ingredients ?? (previous.ingredients as string[] | undefined) ?? [],
    tasteTags: input.tasteTags ?? (previous.tasteTags as string[] | undefined) ?? [],
    nutritionTags: input.nutritionTags ?? (previous.nutritionTags as string[] | undefined) ?? [],
    applicableMeals: input.applicableMeals ?? (previous.applicableMeals as string[] | undefined) ?? [],
    dishTypeIds: input.dishTypeIds ?? ((previous.dishTypes as Array<{ id: string }> | undefined) ?? []).map((type) => type.id),
    options: input.options ?? (previous.options as unknown[] | undefined) ?? [],
    prepMinutes: input.prepMinutes === undefined ? (previous.prepMinutes as number | null | undefined) ?? null : input.prepMinutes,
    displayOrder: input.displayOrder ?? Number(previous.displayOrder ?? 0),
    recommended: input.recommended ?? Boolean(previous.recommended),
    adminNote: input.adminNote ?? String(previous.adminNote ?? '')
  };
  if (!value.applicableMeals.length || value.dishTypeIds.length === 0) throw new AppError(400, 'VALIDATION_ERROR', '菜品至少需要一个适用餐次和一个菜品类型');
  if (new Set(value.applicableMeals).size !== value.applicableMeals.length) throw new AppError(400, 'VALIDATION_ERROR', '适用餐次不可重复');
  if (new Set(value.dishTypeIds).size !== value.dishTypeIds.length) throw new AppError(400, 'VALIDATION_ERROR', '菜品类型不可重复');
  validateTypes(database, familyId, value.dishTypeIds);
  validateImage(database, familyId, value.imageId);
  const now = nowUtc();
  const id = dishId || createUlid();
  const previousImageId = (previous.imageId as string | null | undefined) ?? null;
  const query = version === undefined
    ? 'INSERT INTO dishes (id, family_id, name, image_id, description, ingredients_json, taste_tags_json, nutrition_tags_json, applicable_meals_json, options_json, prep_minutes, display_order, recommended, status, admin_note, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'ACTIVE\', ?, 1, ?, ?)'
    : 'UPDATE dishes SET name = ?, image_id = ?, description = ?, ingredients_json = ?, taste_tags_json = ?, nutrition_tags_json = ?, applicable_meals_json = ?, options_json = ?, prep_minutes = ?, display_order = ?, recommended = ?, admin_note = ?, version = version + 1, updated_at = ? WHERE id = ? AND family_id = ? AND version = ?';
  const values = version === undefined
    ? [id, familyId, value.name, value.imageId, value.description, JSON.stringify(value.ingredients), JSON.stringify(value.tasteTags), JSON.stringify(value.nutritionTags), JSON.stringify(value.applicableMeals), JSON.stringify(value.options), value.prepMinutes, value.displayOrder, value.recommended ? 1 : 0, value.adminNote, now, now]
    : [value.name, value.imageId, value.description, JSON.stringify(value.ingredients), JSON.stringify(value.tasteTags), JSON.stringify(value.nutritionTags), JSON.stringify(value.applicableMeals), JSON.stringify(value.options), value.prepMinutes, value.displayOrder, value.recommended ? 1 : 0, value.adminNote, now, id, familyId, version];
  const result = database.sqlite.prepare(query).run(...values);
  if (version !== undefined && result.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '菜品已被更新，请刷新后重试');
  database.sqlite.prepare('DELETE FROM dish_type_assignments WHERE dish_id = ?').run(id);
  const insertAssignment = database.sqlite.prepare('INSERT INTO dish_type_assignments (dish_id, dish_type_id, created_at) VALUES (?, ?, ?)');
  for (const typeId of value.dishTypeIds) insertAssignment.run(id, typeId, now);
  if (previousImageId !== value.imageId) {
    if (previousImageId) adjustImageReference(database, familyId, previousImageId, -1);
    if (value.imageId) adjustImageReference(database, familyId, value.imageId, 1);
  }
  return fetchDish(database, familyId, id, true) ?? { id };
}

export function createDishRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();
  const authenticated = requireMember(database, env);
  router.get('/dishes', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const editor = isMenuEditor(current);
      const mealType = typeof req.query.mealType === 'string' ? req.query.mealType : undefined;
      const dishTypeId = typeof req.query.dishTypeId === 'string' && req.query.dishTypeId ? req.query.dishTypeId : undefined;
      const includeInactive = editor && req.query.includeInactive === 'true';
      if (!editor && !['breakfast', 'lunch', 'dinner'].includes(mealType ?? '')) throw new AppError(400, 'VALIDATION_ERROR', '家庭成员查询菜品时必须提供有效餐次');
      if (mealType && !['breakfast', 'lunch', 'dinner'].includes(mealType)) throw new AppError(400, 'VALIDATION_ERROR', '餐次参数无效');
      if (dishTypeId) {
        const type = database.sqlite.prepare('SELECT id, status FROM dish_types WHERE id = ? AND family_id = ?').get(dishTypeId, current.familyId) as { id: string; status: string } | undefined;
        if (!type || (!editor && type.status !== 'ACTIVE')) throw new AppError(422, 'DISH_TYPE_NOT_AVAILABLE', '菜品类型不可用');
      }
      const conditions = ['d.family_id = ?'];
      const params: Array<string | number> = [current.familyId];
      if (!includeInactive) conditions.push("d.status = 'ACTIVE'");
      if (mealType) { conditions.push("EXISTS (SELECT 1 FROM json_each(d.applicable_meals_json) WHERE value = ?)"); params.push(mealType); }
      if (dishTypeId) { conditions.push('EXISTS (SELECT 1 FROM dish_type_assignments dta WHERE dta.dish_id = d.id AND dta.dish_type_id = ?)'); params.push(dishTypeId); }
      if (typeof req.query.keyword === 'string' && req.query.keyword.trim()) { conditions.push('d.name LIKE ?'); params.push(`%${req.query.keyword.trim()}%`); }
      if (typeof req.query.tasteTag === 'string' && req.query.tasteTag.trim()) { conditions.push('EXISTS (SELECT 1 FROM json_each(d.taste_tags_json) WHERE value = ?)'); params.push(req.query.tasteTag.trim()); }
      if (typeof req.query.nutritionTag === 'string' && req.query.nutritionTag.trim()) { conditions.push('EXISTS (SELECT 1 FROM json_each(d.nutrition_tags_json) WHERE value = ?)'); params.push(req.query.nutritionTag.trim()); }
      if (typeof req.query.maxPrepMinutes === 'string' && /^\d+$/.test(req.query.maxPrepMinutes)) { conditions.push('(d.prep_minutes IS NULL OR d.prep_minutes <= ?)'); params.push(Number(req.query.maxPrepMinutes)); }
      const rows = database.sqlite.prepare(`SELECT d.id FROM dishes d WHERE ${conditions.join(' AND ')} ORDER BY d.recommended DESC, d.display_order ASC, d.created_at DESC`).all(...params) as Array<{ id: string }>;
      respond(res, { items: rows.map(({ id }) => fetchDish(database, current.familyId, id, editor)), total: rows.length });
    } catch (error) { next(error); }
  });

  router.get('/dishes/:dishId', authenticated, (req, res, next) => {
    try {
      const current = currentMember(res);
      const editor = isMenuEditor(current);
      const dish = fetchDish(database, current.familyId, String(req.params.dishId), editor);
      if (!dish || (!editor && dish.status !== 'ACTIVE')) throw new AppError(404, 'NOT_FOUND', '菜品不存在');
      respond(res, dish);
    } catch (error) { next(error); }
  });

  router.post('/dishes', authenticated, (req, res, next) => {
    try {
      const current = menuEditor(res);
      const input = dishCreateSchema.parse(req.body) as DishCreateInput;
      const result = database.sqlite.transaction(() => {
        const dish = writeDish(database, current.familyId, input, '');
        const now = nowUtc();
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `新增了菜品“${String(dish.name)}”`, entityType: 'DISH', entityId: String(dish.id), dedupeKey: `dish-pool:${current.familyId}:${String(dish.id)}:${String(dish.version)}`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_CREATED', entityType: 'DISH', entityId: String(dish.id), summary: { version: dish.version, applicableMeals: dish.applicableMeals, dishTypeCount: (dish.dishTypes as unknown[]).length }, requestId: String(res.locals.requestId), now });
        return dish;
      })();
      respond(res, result, 201);
    } catch (error) { next(error); }
  });

  router.patch('/dishes/:dishId', authenticated, (req, res, next) => {
    try {
      const current = menuEditor(res);
      const input = dishPatchSchema.parse(req.body) as DishPatchInput;
      const result = database.sqlite.transaction(() => {
        const dish = writeDish(database, current.familyId, input, String(req.params.dishId), input.version);
        const now = nowUtc();
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `更新了菜品“${String(dish.name)}”`, entityType: 'DISH', entityId: String(dish.id), dedupeKey: `dish-pool:${current.familyId}:${String(dish.id)}:${String(dish.version)}`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_UPDATED', entityType: 'DISH', entityId: String(dish.id), summary: { version: dish.version, applicableMeals: dish.applicableMeals, dishTypeCount: (dish.dishTypes as unknown[]).length }, requestId: String(res.locals.requestId), now });
        return dish;
      })();
      respond(res, result);
    } catch (error) { next(error); }
  });

  router.post('/dishes/:dishId/duplicate', authenticated, (req, res, next) => {
    try {
      const current = menuEditor(res);
      const source = fetchDish(database, current.familyId, String(req.params.dishId), true);
      if (!source) throw new AppError(404, 'NOT_FOUND', '菜品不存在');
      const input = dishCreateSchema.parse({
        name: `${String(source.name)}（副本）`,
        imageId: source.imageId,
        description: source.description,
        ingredients: source.ingredients,
        tasteTags: source.tasteTags,
        nutritionTags: source.nutritionTags,
        applicableMeals: source.applicableMeals,
        dishTypeIds: (source.dishTypes as Array<{ id: string }>).map((type) => type.id),
        options: source.options,
        prepMinutes: source.prepMinutes,
        displayOrder: Number(source.displayOrder) + 1,
        recommended: false,
        adminNote: source.adminNote
      });
      const result = database.sqlite.transaction(() => {
        const dish = writeDish(database, current.familyId, input, '');
        const now = nowUtc();
        notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `新增了菜品“${String(dish.name)}”`, entityType: 'DISH', entityId: String(dish.id), dedupeKey: `dish-pool:${current.familyId}:${String(dish.id)}:${String(dish.version)}`, now, recipientRole: 'MEMBER' });
        writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: 'DISH_DUPLICATED', entityType: 'DISH', entityId: String(dish.id), summary: { sourceDishId: String(req.params.dishId), version: dish.version }, requestId: String(res.locals.requestId), now });
        return dish;
      })();
      respond(res, result, 201);
    } catch (error) { next(error); }
  });

  for (const action of ['activate', 'deactivate'] as const) {
    router.post(`/dishes/:dishId/${action}`, authenticated, (req, res, next) => {
      try {
        const current = menuEditor(res);
        const dishId = String(req.params.dishId);
        const input = dishActionSchema.parse(req.body);
        const status = action === 'activate' ? 'ACTIVE' : 'INACTIVE';
        const result = database.sqlite.transaction(() => {
          const now = nowUtc();
          const update = database.sqlite.prepare('UPDATE dishes SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND family_id = ? AND version = ?').run(status, now, dishId, current.familyId, input.version);
          if (update.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '菜品已被更新，请刷新后重试');
          notifyFamily(database, { familyId: current.familyId, actorMemberId: current.id, type: 'DISH_POOL_UPDATED', title: '菜品池有更新', body: `${status === 'ACTIVE' ? '启用了' : '停用了'}一道菜品`, entityType: 'DISH', entityId: dishId, dedupeKey: `dish-pool:${current.familyId}:${dishId}:${input.version + 1}`, now, recipientRole: 'MEMBER' });
          writeAuditLog(database, { familyId: current.familyId, actorMemberId: current.id, action: status === 'ACTIVE' ? 'DISH_ACTIVATED' : 'DISH_DEACTIVATED', entityType: 'DISH', entityId: dishId, summary: { status, version: input.version + 1 }, requestId: String(res.locals.requestId), now });
          return { id: dishId, status, version: input.version + 1 };
        })();
        respond(res, result);
      } catch (error) { next(error); }
    });
  }
  return router;
}
