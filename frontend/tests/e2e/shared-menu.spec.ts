import { expect, test, type Page } from '@playwright/test';
import {
  dishFixtures,
  dishTypeFixtures,
  memberSession,
  mockDashboard,
  mockDishTypes,
  mockDishes,
  mockFamily,
  mockMenuData,
  mockOrderDetail,
  mockSession,
  orderDetailFixture,
} from './helpers';

/**
 * 家庭共享菜单（用户需求）：
 * 同一日期 + 餐次只有一份菜单，家庭成员相互可见（点了多少个菜、菜品列表），
 * 任何成员都可以添加菜品、删除菜品；订单日锁定后只读。
 */

interface ItemsCall {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

interface MenuItem {
  id: string;
  dishId: string;
  dishName: string;
  quantity: number;
  selectedOptions: unknown[];
}

/**
 * 共享菜单模拟：详情接口与增量写接口**共享同一份可变状态**，
 * 因此加菜/删菜后重新拉取详情（invalidate）能看到最新菜单，与真实后端一致。
 */
async function mockSharedMenu(page: Page): Promise<ItemsCall[]> {
  const calls: ItemsCall[] = [];
  let current: Record<string, unknown> & { version: number; items: MenuItem[] } = {
    ...orderDetailFixture,
    items: orderDetailFixture.items.map((item) => ({ ...item })),
  };

  await page.route(/\/api\/v1\/orders\/[^/]+$/, (route) =>
    route.fulfill({ json: { data: current } }),
  );

  await page.route(/\/api\/v1\/orders\/[^/]+\/items(\/[^/]+)?$/, async (route) => {
    const request = route.request();
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown>;
    } catch {
      body = null;
    }
    calls.push({ method: request.method(), path: new URL(request.url()).pathname, body });

    const isDelete = request.method() === 'DELETE';
    current = {
      ...current,
      version: current.version + 1,
      lastModifiedAt: '2026-10-08T04:00:00.000Z',
      lastModifiedBy: 'member-2',
      lastModifiedByNickname: '妈妈',
      items: isDelete
        ? current.items.slice(0, 1)
        : [
            ...current.items,
            { id: 'item-3', dishId: 'dish-new', dishName: '清炒时蔬', quantity: 1, selectedOptions: [] },
          ],
    };
    await route.fulfill({ json: { data: current } });
  });

  return calls;
}

/** 订单列表接口：返回给定条目（正则避免匹配到详情接口）。 */
async function mockOrderList(page: Page, items: unknown[]) {
  await page.route(/\/api\/v1\/orders(\?|$)/, (route) =>
    route.fulfill({ json: { data: { items, total: items.length } } }),
  );
}

/** 今日页夹具：晚餐已有共享菜单（提交人与菜品摘要由此展示）。 */
const dashboardWithSharedMenu = {
  date: '2026-10-08',
  meals: [
    { mealType: 'breakfast', orderDate: '2026-10-08', isLocked: false, availableDishCount: 1, order: null },
    { mealType: 'lunch', orderDate: '2026-10-08', isLocked: false, availableDishCount: 3, order: null },
    {
      mealType: 'dinner',
      orderDate: '2026-10-08',
      isLocked: false,
      availableDishCount: 3,
      order: { id: 'order-1', status: 'PLACED', version: 1, isLocked: false },
    },
  ],
};

const orderSummaryFixture = {
  id: 'order-1',
  orderDate: '2026-10-08',
  mealType: 'dinner',
  status: 'PLACED',
  locked: false,
  memberId: 'member-1',
  memberNickname: '大聪明他爹',
  mealResult: null,
  version: 2,
  submittedAt: '2026-10-08T01:00:00.000Z',
  lastModifiedAt: '2026-10-08T03:00:00.000Z',
  lastModifiedByNickname: '妈妈',
  itemCount: 2,
  dishNames: '番茄炖牛腩、蒜蓉西兰花',
  cancelledAt: null,
};

test.describe('共享菜单 · 加减菜品', () => {
  test('详情页展示菜数与清单，任何成员都能移除菜品（增量接口不带 version）', async ({ page }) => {
    await mockSession(page, memberSession);
    const calls = await mockSharedMenu(page);

    await page.goto('/orders/order-1');

    await expect(page.getByRole('heading', { name: /共享菜单/ })).toBeVisible();
    await expect(page.getByText('共 2 道菜')).toBeVisible();
    await expect(page.getByText('番茄炖牛腩')).toBeVisible();
    await expect(page.getByText('蒜蓉西兰花')).toBeVisible();

    await page.getByRole('button', { name: '移除 蒜蓉西兰花' }).click();
    // exact：避免子串匹配到行内的「移除 <菜名>」按钮（Popconfirm 确认按钮文本是「移除」）
    await page.getByRole('button', { name: '移除', exact: true }).click();

    await expect.poll(() => calls.length).toBe(1);
    const removed = calls[0];
    expect(removed?.method).toBe('DELETE');
    expect(removed?.path).toBe('/api/v1/orders/order-1/items/item-2');
    expect(removed?.body).toBeNull();

    // 重新拉取详情后展示最新菜单，并显示最后修改人
    await expect(page.getByText('共 1 道菜')).toBeVisible();
    await expect(page.getByText(/妈妈 最后一次修改/)).toBeVisible();
  });

  test('加菜：从菜品池点选即写入共享菜单，请求体不含 version（不覆盖他人改动）', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockDishes(page, dishFixtures);
    await mockDishTypes(page, dishTypeFixtures);
    const calls = await mockSharedMenu(page);

    await page.goto('/orders/order-1');
    await page.getByRole('button', { name: '加菜' }).first().click();

    await expect(page.getByText('加菜 · 晚餐')).toBeVisible();
    // 菜品池按餐次过滤：必须挑一道适用于晚餐、且不在当前菜单里的菜
    const target = dishFixtures.find(
      (dish) => dish.applicableMeals.includes('dinner') && !['dish-beef', 'dish-veg'].includes(dish.id),
    );
    if (!target) throw new Error('E2E 夹具缺少可加入的晚餐菜品');
    await page.getByRole('button', { name: `选择${target.name}` }).click();

    await expect.poll(() => calls.length).toBe(1);
    const added = calls[0];
    expect(added?.method).toBe('POST');
    expect(added?.path).toBe('/api/v1/orders/order-1/items');
    expect(added?.body).toMatchObject({ dishId: target.id, quantity: 1, selectedOptionIds: [] });
    expect(added?.body).not.toHaveProperty('version');

    // 新菜立即出现在共享菜单里
    await expect(page.getByText('共 3 道菜')).toBeVisible();
  });

  test('已锁定菜单：没有加菜与移除入口', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page, { ...orderDetailFixture, locked: true });

    await page.goto('/orders/order-1');

    await expect(page.getByText('已锁定')).toBeVisible();
    await expect(page.getByRole('button', { name: '加菜' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^移除 / })).toHaveCount(0);
  });
});

test.describe('共享菜单 · 相互可见', () => {
  test('订单列表：展示「谁点的」「几个菜、什么菜」「谁改过」', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderList(page, [orderSummaryFixture]);

    await page.goto('/orders');

    await expect(page.getByText(/大聪明他爹 提交/)).toBeVisible();
    await expect(page.getByText('2 道菜 · 番茄炖牛腩、蒜蓉西兰花')).toBeVisible();
    await expect(page.getByText(/妈妈 改过/)).toBeVisible();
  });

  test('今日页：餐次卡展示提交人与菜品摘要', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockDashboard(page, dashboardWithSharedMenu);
    await mockOrderDetail(page, orderDetailFixture);
    await mockFamily(page);

    await page.goto('/');

    await expect(page.getByText('大聪明他爹 点的 · 番茄炖牛腩、蒜蓉西兰花')).toBeVisible();
  });

  test('点菜页：该餐次已有菜单时提示「加入维护」并切到编辑态', async ({ page }) => {
    await mockMenuData(page);
    await mockOrderList(page, [orderSummaryFixture]);

    await page.goto('/menu?date=2026-10-08&meal=dinner');

    await expect(page.getByText(/这一餐全家已经有一份菜单/)).toBeVisible();
    await expect(page.getByText(/大聪明他爹 提交 · 2 道菜/)).toBeVisible();

    await page.getByRole('button', { name: '加入维护' }).click();

    await expect(page).toHaveURL(/orderId=order-1/);
    await expect(page.getByRole('heading', { name: /共享菜单 · 晚餐菜品/ })).toBeVisible();
  });
});
