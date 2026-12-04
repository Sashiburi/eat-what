import { describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/runMigrations.js';
import { runOrderLockScan } from '../src/jobs/orderLockJob.js';
import { businessDate, shiftIsoDate } from '../src/lib/time.js';
import type { AppEnv } from '../src/config/env.js';

const env: AppEnv = {
  NODE_ENV: 'test',
  PORT: 3002,
  TZ: 'Asia/Shanghai',
  PUBLIC_BASE_URL: 'http://localhost:3002',
  DATABASE_PATH: ':memory:',
  UPLOAD_DIR: './data/uploads',
  BACKUP_DIR: './data/backups',
  SETUP_TOKEN: 'a'.repeat(24),
  SESSION_SECRET: 'b'.repeat(32),
  INVITE_HMAC_SECRET: 'c'.repeat(32),
  SESSION_TTL_DAYS: 30,
  TRUST_PROXY: 0,
  LOG_LEVEL: 'silent',
  ALLOW_INSECURE_HTTP: '0'
};

const database = createDatabase(env);
runMigrations(database);
const app: Express = createApp({ env, database });

const ORIGIN = env.PUBLIC_BASE_URL;
const today = businessDate();
const futureDate = shiftIsoDate(today, 2);
const pastDate = shiftIsoDate(today, -1);

function agent(): ReturnType<typeof request.agent> {
  return request.agent(app);
}

describe('family setup and menu edit permission', () => {
  it('runs the full order lifecycle including order-date locking', async () => {
    // 1. 初始化家庭，管理员会话
    const admin = agent();
    const setupResponse = await admin.post('/api/v1/setup')
      .set('X-Setup-Token', env.SETUP_TOKEN)
      .set('Origin', ORIGIN)
      .send({ familyName: '测试家庭', adminNickname: '管理员', username: 'admin', password: 'admin2026' });
    expect(setupResponse.status).toBe(201);
    const inviteCode = setupResponse.body.data.inviteCode as string;

    // 2. 两名成员加入（MEMBER，默认无菜单编辑权限）
    const mom = agent();
    await mom.post('/api/v1/auth/join').set('Origin', ORIGIN).send({ inviteCode, nickname: '妈妈' });
    const dad = agent();
    const dadJoin = await dad.post('/api/v1/auth/join').set('Origin', ORIGIN).send({ inviteCode, nickname: '爸爸' });
    expect(dadJoin.body.data.role).toBe('member');
    expect(dadJoin.body.data.canEditMenu).toBe(false);

    // 3. 管理员授予爸爸菜单编辑权限
    const membersResponse = await admin.get('/api/v1/family/members');
    expect(membersResponse.status).toBe(200);
    const members = membersResponse.body.data.items as Array<{ id: string; nickname: string; role: string; version: number }>;
    const dadMember = members.find((item) => item.nickname === '爸爸');
    expect(dadMember?.role).toBe('member');
    if (!dadMember) throw new Error('成员爸爸不存在');
    const grantResponse = await admin.patch(`/api/v1/family/members/${dadMember.id}/menu-edit`)
      .set('Origin', ORIGIN)
      .send({ canEditMenu: true, version: dadMember.version });
    expect(grantResponse.status).toBe(200);
    const dadMe = await dad.get('/api/v1/auth/me');
    expect(dadMe.body.data.canEditMenu).toBe(true);

    // 4. 菜单编辑权限生效：爸爸可建类型与菜品，妈妈被拒
    const typeResponse = await dad.post('/api/v1/dish-types').set('Origin', ORIGIN).send({ name: '家常菜' });
    expect(typeResponse.status).toBe(201);
    const momForbidden = await mom.post('/api/v1/dish-types').set('Origin', ORIGIN).send({ name: '妈妈私建' });
    expect(momForbidden.status).toBe(403);
    expect(momForbidden.body.error.code).toBe('FORBIDDEN');

    const dishType = typeResponse.body.data as { id: string };
    const dishResponse = await dad.post('/api/v1/dishes').set('Origin', ORIGIN).send({
      name: '番茄炒蛋',
      imageId: null,
      description: '国民家常菜',
      ingredients: ['番茄', '鸡蛋'],
      tasteTags: ['酸甜'],
      nutritionTags: ['高蛋白'],
      applicableMeals: ['lunch', 'dinner'],
      dishTypeIds: [dishType.id],
      options: [],
      prepMinutes: 10,
      displayOrder: 0,
      recommended: true,
      adminNote: ''
    });
    expect(dishResponse.status).toBe(201);
    const dish = dishResponse.body.data as { id: string };

    // 5. 成员查询菜品必须带餐次
    const momNoMeal = await mom.get('/api/v1/dishes');
    expect(momNoMeal.status).toBe(400);
    const momWithMeal = await mom.get('/api/v1/dishes?mealType=lunch');
    expect(momWithMeal.status).toBe(200);
    expect(momWithMeal.body.data.total).toBe(1);

    // 5.1 按餐次查询类型（回归：曾因绑定参数比 SQL 占位符多一个而整体 500）
    const typesByMeal = await mom.get('/api/v1/dish-types?mealType=lunch');
    expect(typesByMeal.status).toBe(200);
    expect(typesByMeal.body.data).toHaveLength(1);
    expect(typesByMeal.body.data[0].name).toBe('家常菜');
    expect(typesByMeal.body.data[0].availableDishCount).toBe(1);

    const typesWithOtherMeal = await mom.get('/api/v1/dish-types?mealType=breakfast');
    expect(typesWithOtherMeal.status).toBe(200);
    expect(typesWithOtherMeal.body.data).toHaveLength(0);

    // 成员查询类型必须带餐次；菜单编辑者可不带（管理端类型列表）
    const momTypesNoMeal = await mom.get('/api/v1/dish-types');
    expect(momTypesNoMeal.status).toBe(400);
    const dadTypesNoMeal = await dad.get('/api/v1/dish-types?includeInactive=true');
    expect(dadTypesNoMeal.status).toBe(200);
    expect(dadTypesNoMeal.body.data).toHaveLength(1);

    // 6. 未来订单：创建成功、可修改、重复创建被拒
    const orderBody = {
      date: futureDate,
      mealType: 'lunch',
      note: '少油',
      items: [{ dishId: dish.id, quantity: 1, selectedOptionIds: [] }],
      adminOverride: null
    };
    const momOrder = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-1')
      .send(orderBody);
    expect(momOrder.status).toBe(201);
    expect(momOrder.body.data.status).toBe('PLACED');
    expect(momOrder.body.data.locked).toBe(false);
    expect(momOrder.body.data.items[0].dishName).toBe('番茄炒蛋');
    const orderId = momOrder.body.data.id as string;

    const duplicated = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-2')
      .send(orderBody);
    expect(duplicated.status).toBe(409);
    expect(duplicated.body.error.code).toBe('ORDER_ALREADY_EXISTS');

    const patched = await mom.patch(`/api/v1/orders/${orderId}`)
      .set('Origin', ORIGIN)
      .send({ ...orderBody, version: 1, note: '多放葱' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.note).toBe('多放葱');
    expect(patched.body.data.items[0].dishName).toBe('番茄炒蛋');

    // 6.1 管理员为自己下单不需要「代操作原因」（回归：旧实现无条件校验导致 422）
    // 注意：测试菜品适用午餐/晚餐，因此这里用 lunch（不同日期餐次与用例 6/7 不冲突）
    const adminOwnOrder = await admin.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'admin-own-order')
      .send({ ...orderBody, date: today, mealType: 'lunch', adminOverride: null });
    expect(adminOwnOrder.status).toBe(201);
    expect(adminOwnOrder.body.data.locked).toBe(false);

    // 7. 今日订单：订单日当天 24 点后才锁定，因此当天仍可修改与取消
    const todayOrder = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-today')
      .send({ ...orderBody, date: today, mealType: 'dinner' });
    expect(todayOrder.status).toBe(201);
    expect(todayOrder.body.data.locked).toBe(false);
    const todayOrderId = todayOrder.body.data.id as string;

    const patchedToday = await mom.patch(`/api/v1/orders/${todayOrderId}`)
      .set('Origin', ORIGIN)
      .send({ ...orderBody, date: today, mealType: 'dinner', version: 1, note: '当天改备注' });
    expect(patchedToday.status).toBe(200);
    expect(patchedToday.body.data.note).toBe('当天改备注');

    const cancelledToday = await mom.post(`/api/v1/orders/${todayOrderId}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: '当天临时调整', version: 2 });
    expect(cancelledToday.status).toBe(200);
    expect(cancelledToday.body.data.status).toBe('PENDING');

    const recreatedToday = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-today-2')
      .send({ ...orderBody, date: today, mealType: 'dinner' });
    expect(recreatedToday.status).toBe(201);
    const lockedOrderId = recreatedToday.body.data.id as string;

    // 8. 锁定扫描：订单日当天不锁定；订单日改为昨天后才落库锁定并写 LOCK 日志
    expect(runOrderLockScan(database)).toBe(0);
    const stillEditable = await mom.get(`/api/v1/orders/${lockedOrderId}`);
    expect(stillEditable.body.data.locked).toBe(false);

    database.sqlite.prepare('UPDATE orders SET order_date = ? WHERE id = ?').run(pastDate, lockedOrderId);

    const lockedCount = runOrderLockScan(database);
    expect(lockedCount).toBeGreaterThanOrEqual(1);
    const afterScan = await mom.get(`/api/v1/orders/${lockedOrderId}`);
    expect(afterScan.body.data.locked).toBe(true);
    const lockLog = (afterScan.body.data.logs as Array<{ event: string }>).find((log) => log.event === 'LOCK');
    expect(lockLog).toBeTruthy();

    const patchLocked = await mom.patch(`/api/v1/orders/${lockedOrderId}`)
      .set('Origin', ORIGIN)
      .send({ ...orderBody, date: pastDate, mealType: 'dinner', version: 1 });
    expect(patchLocked.status).toBe(422);
    expect(patchLocked.body.error.code).toBe('ORDER_LOCKED');

    // 恢复订单日：locked 已落库（真实环境由扫描任务在订单日过后写入），后续 dashboard 断言依赖今日订单
    database.sqlite.prepare('UPDATE orders SET order_date = ? WHERE id = ?').run(today, lockedOrderId);

    // 9. 管理员标记用餐结果：未来订单不允许；订单日已到的订单允许，且「已锁定」不影响用餐结果标记
    const earlyResult = await admin.post(`/api/v1/orders/${orderId}/meal-result`)
      .set('Origin', ORIGIN)
      .send({ result: 'EATEN' });
    expect(earlyResult.status).toBe(422);

    const marked = await admin.post(`/api/v1/orders/${lockedOrderId}/meal-result`)
      .set('Origin', ORIGIN)
      .send({ result: 'EATEN', note: '全部吃完' });
    expect(marked.status).toBe(200);
    expect(marked.body.data.mealResult).toBe('EATEN');

    const markedAgain = await admin.post(`/api/v1/orders/${lockedOrderId}/meal-result`)
      .set('Origin', ORIGIN)
      .send({ result: 'EATEN' });
    expect(markedAgain.status).toBe(422);
    expect(markedAgain.body.error.code).toBe('MEAL_RESULT_ALREADY_SET');

    // 10. 成员标记用餐结果被拒（仅管理员）
    const momMark = await mom.post(`/api/v1/orders/${orderId}/meal-result`)
      .set('Origin', ORIGIN)
      .send({ result: 'EATEN' });
    expect(momMark.status).toBe(403);

    // 11. 评价前置：已用餐订单可评价，未标记订单被拒
    const reviewCreated = await mom.put(`/api/v1/orders/${todayOrderId}/review`)
      .set('Origin', ORIGIN)
      .send({ tasteScore: 5, satiety: 'JUST_RIGHT', eatAgain: true, comment: '很棒' });
    expect(reviewCreated.status).toBe(201);

    const reviewDenied = await mom.put(`/api/v1/orders/${orderId}/review`)
      .set('Origin', ORIGIN)
      .send({ tasteScore: 4, satiety: 'JUST_RIGHT', eatAgain: false, comment: '' });
    expect(reviewDenied.status).toBe(422);
    expect(reviewDenied.body.error.code).toBe('REVIEW_NOT_ALLOWED');

    // 12. 取消未来订单后可重新点菜（复用原订单行）
    const cancelled = await mom.post(`/api/v1/orders/${orderId}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: '改吃面', version: 2 });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('PENDING');

    const reordered = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-reuse')
      .send(orderBody);
    expect(reordered.status).toBe(201);
    expect(reordered.body.data.id).toBe(orderId);
    expect(reordered.body.data.status).toBe('PLACED');

    // 13. 日期越界：过去日期不可点，超过 4 天窗口不可点
    const pastOrder = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-past')
      .send({ ...orderBody, date: pastDate, mealType: 'breakfast' });
    expect(pastOrder.status).toBe(422);
    expect(pastOrder.body.error.code).toBe('DATE_OUT_OF_RANGE');

    const farFuture = await mom.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'mom-order-far')
      .send({ ...orderBody, date: shiftIsoDate(today, 4), mealType: 'lunch' });
    expect(farFuture.status).toBe(422);

    // 14. 管理员为自己下单不需要代操作原因：后端不支持指定 memberId，因此不存在真正的“代点”；
    //     adminOverride 只对「代改 / 代取消他人订单」有意义（见 PATCH 与 cancel 的条件校验）。
    const adminOwnOrderLater = await admin.post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'admin-order-1')
      .send({ ...orderBody, date: shiftIsoDate(today, 3), mealType: 'dinner', adminOverride: null });
    expect(adminOwnOrderLater.status).toBe(201);
    expect(adminOwnOrderLater.body.data.locked).toBe(false);

    const momList = await mom.get('/api/v1/orders');
    expect(momList.status).toBe(200);
    expect((momList.body.data.items as Array<{ memberId: string }>).every((order) => order.memberId !== null)).toBe(true);
    const adminList = await admin.get('/api/v1/orders');
    expect(adminList.body.data.total).toBeGreaterThanOrEqual(3);

    // 15. dashboard：含 orderDate 与 isLocked；meals[].order 是个人订单，编辑者可见家庭级待办
    const momDashboard = await mom.get(`/api/v1/dashboard?date=${today}`);
    expect(momDashboard.status).toBe(200);
    const meals = momDashboard.body.data.meals as Array<{ mealType: string; orderDate: string; isLocked: boolean; order: unknown }>;
    expect(meals).toHaveLength(3);
    expect(meals.every((meal) => meal.orderDate === today)).toBe(true);
    const dinnerMeal = meals.find((meal) => meal.mealType === 'dinner');
    expect(dinnerMeal?.order).toBeTruthy();
    expect(momDashboard.body.data.pendingOrderCount).toBeUndefined();

    const dadDashboard = await dad.get(`/api/v1/dashboard?date=${today}`);
    expect(dadDashboard.body.data.pendingOrderCount).toBeGreaterThanOrEqual(1);
  });
});
