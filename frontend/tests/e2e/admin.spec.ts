import { expect, test, type Page } from '@playwright/test';
import { adminSession, memberSession, mockSession } from './helpers';

/**
 * Phase 6 门禁：用餐结果不可重复标记、代取消原因必填、成员权限开关、
 * 邀请码一次性展示、提醒未读/深链与角色权限。
 */

const dashboardFixture = {
  date: '2026-10-08',
  meals: [
    {
      mealType: 'lunch',
      orderDate: '2026-10-08',
      isLocked: false,
      availableDishCount: 3,
      order: null,
    },
  ],
  pendingOrderCount: 2,
  todos: {
    missingMealResults: [
      { id: 'order-old', orderDate: '2026-10-07', mealType: 'dinner', memberId: 'member-1' },
    ],
    todayMissingOrders: [{ mealType: 'breakfast' }],
  },
};

const membersFixture = {
  items: [
    {
      id: 'admin-1',
      nickname: '大聪明他爹',
      role: 'admin',
      canEditMenu: true,
      active: true,
      version: 1,
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'member-1',
      nickname: '小明',
      role: 'member',
      canEditMenu: false,
      active: true,
      version: 1,
      createdAt: '2026-10-02T00:00:00.000Z',
    },
  ],
};

/** 与 GET /family 真实响应一致（数组式 mealSettings，无邀请码/通知设置）。 */
const familyFixture = {
  id: 'family-1',
  name: '喵屋',
  timezone: 'Asia/Shanghai',
  version: 3,
  mealSettings: [
    { mealType: 'breakfast', reminderTimes: ['07:00'], version: 1 },
    { mealType: 'lunch', reminderTimes: ['09:30'], version: 1 },
    { mealType: 'dinner', reminderTimes: [], version: 1 },
  ],
  members: [
    { id: 'admin-1', nickname: '大聪明他爹', role: 'admin', canEditMenu: true },
    { id: 'member-1', nickname: '小明', role: 'member', canEditMenu: false },
  ],
};

const ordersFixture = {
  items: [
    {
      id: 'order-1',
      orderDate: '2026-10-08',
      mealType: 'lunch',
      status: 'PLACED',
      locked: false,
      memberId: 'member-1',
      memberNickname: '小明',
      mealResult: null as string | null,
      version: 1,
      submittedAt: '2026-10-08T01:00:00.000Z',
      cancelledAt: null as string | null,
    },
    {
      id: 'order-2',
      orderDate: '2026-10-08',
      mealType: 'lunch',
      status: 'PLACED',
      locked: false,
      memberId: 'admin-1',
      memberNickname: '大聪明他爹',
      mealResult: 'EATEN',
      version: 2,
      submittedAt: '2026-10-08T01:10:00.000Z',
      cancelledAt: null,
    },
  ],
  total: 2,
};

const notificationsFixture = {
  items: [
    {
      id: 'n-1',
      type: 'ORDER_SUBMITTED',
      title: '有新的点菜',
      body: '小明提交了午餐订单',
      entityType: 'ORDER',
      entityId: 'order-1',
      readAt: null as string | null,
      createdAt: '2026-10-08T01:00:00.000Z',
    },
    {
      id: 'n-2',
      type: 'DISH_POOL_UPDATED',
      title: '菜品池有更新',
      body: '新增了菜品“香煎三文鱼”',
      entityType: 'DISH',
      entityId: 'dish-1',
      readAt: '2026-10-08T02:00:00.000Z',
      createdAt: '2026-10-08T00:00:00.000Z',
    },
  ],
  unreadCount: 1,
};

/** 管理端所需的全部接口模拟（默认管理员登录）。 */
async function mockAdminData(
  page: Page,
  options: { member?: typeof adminSession; family?: typeof familyFixture } = {},
) {
  await mockSession(page, options.member ?? adminSession);
  await page.route('**/api/v1/dashboard**', (route) =>
    route.fulfill({ json: { data: dashboardFixture } }),
  );
  await page.route('**/api/v1/family/members', (route) =>
    route.fulfill({ json: { data: membersFixture } }),
  );
  await page.route('**/api/v1/family', (route) =>
    route.fulfill({ json: { data: options.family ?? familyFixture } }),
  );
  await page.route(/\/api\/v1\/notifications(\?|$)/, (route) =>
    route.fulfill({ json: { data: notificationsFixture } }),
  );
  await page.route('**/api/v1/admin/reviews/summary', (route) =>
    route.fulfill({
      json: {
        data: {
          items: [
            {
              dishId: 'dish-salmon',
              dishName: '香煎三文鱼',
              reviewCount: 4,
              averageTasteScore: 4.5,
              eatAgainCount: 3,
            },
          ],
        },
      },
    }),
  );
}

test.describe('管理员工作台', () => {
  test('待办分组展示，且可直接标记用餐结果', async ({ page }) => {
    await mockAdminData(page);
    const bodies: unknown[] = [];
    await page.route(/\/api\/v1\/orders\/order-old\/meal-result$/, (route) => {
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: {} } });
    });

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: '待记录用餐结果' })).toBeVisible();
    await expect(page.getByText('小明 · 晚餐')).toBeVisible();
    await expect(page.getByText('早餐未点餐')).toBeVisible();

    await page.getByRole('button', { name: /小明 · 晚餐/ }).click();
    const modal = page.getByRole('dialog');
    await modal.getByText('未用餐').click();
    await modal.getByLabel('用餐结果说明').fill('加班没吃');
    await modal.getByRole('button', { name: '确认记录' }).click();

    await expect(page.getByText('用餐结果已记录')).toBeVisible();
    expect(bodies[0]).toMatchObject({ result: 'UNEATEN', note: '加班没吃' });
  });

  test('顶栏铃铛显示未读数并进入提醒页', async ({ page }) => {
    await mockAdminData(page);
    await page.goto('/admin');

    const bell = page.getByRole('button', { name: '提醒，1 条未读' });
    await expect(bell).toBeVisible();
    await bell.click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByText('有新的点菜')).toBeVisible();
  });
});

test.describe('订单处理', () => {
  test('已记录用餐结果的订单不能重复标记', async ({ page }) => {
    await mockAdminData(page);
    await page.route(/\/api\/v1\/orders(\?|$)/, (route) =>
      route.fulfill({ json: { data: ordersFixture } }),
    );

    await page.goto('/admin/orders');
    await expect(page.getByRole('button', { name: '记录结果' })).toBeEnabled();
    await expect(page.getByRole('button', { name: '已记录' })).toBeDisabled();
    await expect(page.getByText('已记录：已用餐')).toBeVisible();
  });
});

test.describe('家庭设置', () => {
  test('家庭改名与邀请码轮换（明文只展示一次）', async ({ page }) => {
    await mockAdminData(page);
    const patches: unknown[] = [];
    await page.route(/\/api\/v1\/family$/, (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      patches.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { ...familyFixture, name: '新名字', version: 4 } } });
    });
    const rotateCalls: string[] = [];
    await page.route(/\/api\/v1\/family\/invite\/rotate$/, (route) => {
      rotateCalls.push(route.request().method());
      return route.fulfill({ json: { data: { inviteCode: 'ABC123' } } });
    });

    await page.goto('/admin/settings');
    await page.getByLabel('家庭名称').fill('新名字');
    await page.getByRole('button', { name: '保存' }).click();
    await expect(page.getByText('家庭名称已更新')).toBeVisible();
    expect(patches[0]).toMatchObject({ familyName: '新名字', version: 3 });

    await page.getByRole('button', { name: '轮换邀请码' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '轮换' }).click();
    await expect(page.getByText('新邀请码（只显示这一次，请立即保存）')).toBeVisible();
    await expect(page.getByText('ABC123')).toBeVisible();
    expect(rotateCalls).toHaveLength(1);
  });

  test('成员权限开关携带 version 提交', async ({ page }) => {
    await mockAdminData(page);
    const bodies: unknown[] = [];
    await page.route(/\/api\/v1\/family\/members\/member-1\/menu-edit$/, (route) => {
      bodies.push(route.request().postDataJSON());
      return route.fulfill({
        json: { data: { ...membersFixture.items[1], canEditMenu: true, version: 2 } },
      });
    });

    await page.goto('/admin/settings');
    await expect(page.getByText('管理员 · 拥有全部权限')).toBeVisible();
    await page.getByRole('switch', { name: '小明的菜单编辑权限' }).click();

    await expect(page.getByText('已允许「小明」维护菜品')).toBeVisible();
    expect(bodies[0]).toMatchObject({ canEditMenu: true, version: 1 });
  });

  test('评价汇总展示每道菜的评分与复点次数', async ({ page }) => {
    await mockAdminData(page);
    await page.goto('/admin/settings');
    await expect(page.getByText('香煎三文鱼')).toBeVisible();
    await expect(page.getByText('4 次评价 · 平均 4.5 分 · 想再吃 3 次')).toBeVisible();
  });

  test('普通成员访问管理端设置被拒绝', async ({ page }) => {
    await mockAdminData(page, { member: memberSession as unknown as typeof adminSession });
    await page.goto('/admin/settings');
    await expect(page.getByText('需要管理员权限')).toBeVisible();
  });
});

test.describe('站内提醒', () => {
  test('未读筛选、标为已读与实体深链', async ({ page }) => {
    await mockAdminData(page);
    const reads: string[] = [];
    await page.route(/\/api\/v1\/notifications\/n-1\/read$/, (route) => {
      reads.push(route.request().method());
      return route.fulfill({ json: { data: { id: 'n-1', readAt: '2026-10-08T03:00:00.000Z' } } });
    });

    await page.goto('/notifications');
    await expect(page.getByText('未读 (1)')).toBeVisible();
    await expect(page.getByText('有新的点菜')).toBeVisible();

    await page.getByText('有新的点菜').click();
    await expect(page).toHaveURL(/\/orders\/order-1$/);
    expect(reads).toHaveLength(1);
  });

  test('全部已读按钮在无未读时禁用', async ({ page }) => {
    await mockAdminData(page);
    await page.route(/\/api\/v1\/notifications(\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: {
            items: notificationsFixture.items.map((item) => ({
              ...item,
              readAt: '2026-10-08T03:00:00.000Z',
            })),
            unreadCount: 0,
          },
        },
      }),
    );

    await page.goto('/notifications');
    await expect(page.getByRole('button', { name: '全部已读' })).toBeDisabled();
  });
});
