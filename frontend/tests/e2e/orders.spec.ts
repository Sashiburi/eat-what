import { expect, test, type Page } from '@playwright/test';
import { memberSession, mockMenuData, mockSession } from './helpers';

/**
 * Phase 4 门禁：提交幂等、失败不丢输入、订单详情快照与时间线、
 * 锁定只读、取消携带 version、评价窗口。
 * 请求捕获统一用数组收集（避免 TS 对 `let x = null` 的控制流收窄）。
 */

interface CapturedOrderWrite {
  key: string | undefined;
  body: {
    date?: string;
    mealType?: string;
    note?: string;
    items?: Array<{ dishId?: string; quantity?: number; selectedOptionIds?: string[] }>;
  };
}

const orderSummaryFixture = {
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
};

const orderDetailFixture = {
  ...orderSummaryFixture,
  familyId: 'family-1',
  mealResultNote: null as string | null,
  mealResultAt: null as string | null,
  mealResultBy: null as string | null,
  note: '少油',
  items: [
    {
      id: 'item-1',
      dishId: 'dish-salmon',
      dishName: '香煎三文鱼',
      quantity: 2,
      selectedOptions: [{ id: 'opt-1', name: '柠檬', type: 'ADD' }],
      snapshot: { name: '香煎三文鱼' },
    },
  ],
  logs: [
    {
      id: 'log-1',
      actorMemberId: 'member-1',
      event: 'SUBMIT',
      fromValue: null,
      toValue: 'PLACED',
      reason: '',
      createdAt: '2026-10-08T01:00:00.000Z',
    },
  ],
  lastModifiedAt: '2026-10-08T01:00:00.000Z',
  lastModifiedBy: 'member-1',
  cancelReason: null as string | null,
  review: null as
    | {
        tasteScore: number;
        satiety: string;
        eatAgain: boolean;
        comment: string;
        createdAt: string;
        updatedAt: string;
      }
    | null,
};

async function mockOrderDetail(page: Page, detail = orderDetailFixture) {
  await page.route('**/api/v1/orders/*', (route) => route.fulfill({ json: { data: detail } }));
}

async function mockOrderList(page: Page, items = [orderSummaryFixture]) {
  // 正则匹配 /orders 与 /orders?...，但不匹配 /orders/:id（详情由 mockOrderDetail 处理）
  await page.route(/\/api\/v1\/orders(\?|$)/, (route) =>
    route.fulfill({ json: { data: { items, total: items.length } } }),
  );
}

/** 选一道菜并打开确认抽屉。 */
async function openConfirmDrawer(page: Page) {
  await page.goto('/menu?date=2026-10-08&meal=lunch');
  await page.getByRole('button', { name: '选择香煎三文鱼' }).click();
  await page.getByRole('button', { name: '确认点菜' }).click();
  return page.getByRole('dialog');
}

test.describe('提交订单', () => {
  test('提交携带 Idempotency-Key 与正确请求体，成功后进入详情页', async ({ page }) => {
    await mockMenuData(page);
    const captured: CapturedOrderWrite[] = [];
    await page.route('**/api/v1/orders', (route) => {
      captured.push({
        key: route.request().headers()['idempotency-key'],
        body: route.request().postDataJSON() as CapturedOrderWrite['body'],
      });
      return route.fulfill({
        status: 201,
        json: { data: { ...orderDetailFixture, id: 'order-new' } },
      });
    });
    await mockOrderDetail(page, { ...orderDetailFixture, id: 'order-new' });

    const drawer = await openConfirmDrawer(page);
    await expect(drawer.getByText('香煎三文鱼')).toBeVisible();
    await drawer.getByRole('button', { name: '确认点菜' }).click();

    await expect(page).toHaveURL(/\/orders\/order-new/);
    expect(captured[0]?.key).toBeTruthy();
    expect(captured[0]?.body).toMatchObject({
      date: '2026-10-08',
      mealType: 'lunch',
      note: '',
      items: [{ dishId: 'dish-salmon', quantity: 1, selectedOptionIds: [] }],
    });
  });

  test('数量调整后随提交体发送', async ({ page }) => {
    await mockMenuData(page);
    const captured: CapturedOrderWrite[] = [];
    await page.route('**/api/v1/orders', (route) => {
      captured.push({
        key: route.request().headers()['idempotency-key'],
        body: route.request().postDataJSON() as CapturedOrderWrite['body'],
      });
      return route.fulfill({
        status: 201,
        json: { data: { ...orderDetailFixture, id: 'order-new' } },
      });
    });
    await mockOrderDetail(page, { ...orderDetailFixture, id: 'order-new' });

    const drawer = await openConfirmDrawer(page);
    await drawer.getByRole('spinbutton', { name: '香煎三文鱼数量' }).fill('3');
    await drawer.getByRole('button', { name: '确认点菜' }).click();

    await expect(page).toHaveURL(/\/orders\/order-new/);
    expect(captured[0]?.body.items?.[0]?.quantity).toBe(3);
  });

  test('提交失败：不自动重试、展示可读错误并保留已选内容，重试复用同一幂等键', async ({
    page,
  }) => {
    await mockMenuData(page);
    const keys: Array<string | undefined> = [];
    await page.route('**/api/v1/orders', (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) {
        return route.fulfill({
          status: 422,
          json: { error: { code: 'ORDER_LOCKED', message: 'locked', requestId: 'e2e' } },
        });
      }
      return route.fulfill({
        status: 201,
        json: { data: { ...orderDetailFixture, id: 'order-new' } },
      });
    });
    await mockOrderDetail(page, { ...orderDetailFixture, id: 'order-new' });

    const drawer = await openConfirmDrawer(page);
    await drawer.getByRole('button', { name: '确认点菜' }).click();

    await expect(drawer.getByText('订单日已过，订单已锁定，不能再修改或取消')).toBeVisible();
    expect(keys).toHaveLength(1);
    await expect(page.getByText('已选 1 道菜')).toBeVisible();

    // 同一次提交意图：重试复用同一幂等键
    await drawer.getByRole('button', { name: '确认点菜' }).click();
    await expect(page).toHaveURL(/\/orders\/order-new/);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });
});

test.describe('订单列表', () => {
  test('进行中与历史分组，历史包含已取消订单', async ({ page }) => {
    await mockMenuData(page);
    await mockOrderList(page, [
      { ...orderSummaryFixture, id: 'order-active', orderDate: '2026-10-09' },
      {
        ...orderSummaryFixture,
        id: 'order-cancelled',
        orderDate: '2026-10-07',
        status: 'PENDING',
        cancelledAt: '2026-10-07T02:00:00.000Z',
      },
    ]);

    await page.goto('/orders');
    // antd Segmented 的 radio input 视觉隐藏：用 checked 断言、用文本点击切换
    await expect(page.getByRole('radio', { name: /进行中 \(1\)/ })).toBeChecked();
    await expect(page.getByText('历史 (1)')).toBeVisible();
    await expect(page.getByText(/10 月 9 日/)).toBeVisible();

    await page.getByText('历史 (1)').click();
    await expect(page.getByRole('radio', { name: /历史 \(1\)/ })).toBeChecked();
    await expect(page.getByText(/10 月 7 日/)).toBeVisible();
    await expect(page.getByText('已取消')).toBeVisible();
  });

  test('列表为空时给出点菜引导', async ({ page }) => {
    await mockMenuData(page);
    await mockOrderList(page, []);
    await page.goto('/orders');
    await expect(page.getByText('暂无进行中的订单')).toBeVisible();
    await expect(page.getByRole('button', { name: '去点菜' })).toBeVisible();
  });
});

test.describe('订单详情', () => {
  test('展示菜品快照、选项、备注、用餐结果与时间线', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page);
    await page.goto('/orders/order-1');

    await expect(page.getByRole('heading', { name: /10 月 8 日 · 午餐/ })).toBeVisible();
    await expect(page.getByText('香煎三文鱼')).toBeVisible();
    await expect(page.getByText('× 2')).toBeVisible();
    await expect(page.getByText('+柠檬')).toBeVisible();
    await expect(page.getByText('少油')).toBeVisible();
    await expect(page.getByText('还没有记录用餐结果。')).toBeVisible();
    await expect(page.getByText('提交订单')).toBeVisible();
    await expect(page.getByRole('button', { name: '修改订单' })).toBeVisible();
    await expect(page.getByRole('button', { name: '取消订单' })).toBeVisible();
  });

  test('已锁定订单：展示锁定提示且没有写入口', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page, { ...orderDetailFixture, locked: true });
    await page.goto('/orders/order-1');

    await expect(page.getByText('订单日当天 24 点后自动锁定，不可修改或取消')).toBeVisible();
    await expect(page.getByRole('button', { name: '修改订单' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '取消订单' })).toHaveCount(0);
  });

  test('已取消订单：展示取消原因，无写入口', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page, {
      ...orderDetailFixture,
      status: 'PENDING',
      cancelReason: '临时有事',
      cancelledAt: '2026-10-08T03:00:00.000Z',
    });
    await page.goto('/orders/order-1');

    await expect(page.getByText('订单已取消：临时有事')).toBeVisible();
    await expect(page.getByRole('button', { name: '取消订单' })).toHaveCount(0);
  });

  test('取消订单：快捷原因与 version 随请求发送', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page);
    const cancelBodies: Array<{ version?: number; reason?: string }> = [];
    await page.route('**/api/v1/orders/order-1/cancel', (route) => {
      cancelBodies.push(route.request().postDataJSON() as { version?: number; reason?: string });
      return route.fulfill({
        json: {
          data: {
            ...orderDetailFixture,
            status: 'PENDING',
            version: 2,
            cancelReason: '临时有事',
            cancelledAt: '2026-10-08T03:00:00.000Z',
          },
        },
      });
    });

    await page.goto('/orders/order-1');
    await page.getByRole('button', { name: '取消订单' }).click();
    await page.getByRole('button', { name: '临时有事' }).click();
    await page.getByRole('button', { name: '确认取消' }).click();

    await expect(page.getByText('订单已取消')).toBeVisible();
    expect(cancelBodies[0]?.version).toBe(1);
    expect(cancelBodies[0]?.reason).toBe('临时有事');
  });

  test('修改订单：进入点菜页并用订单明细预填草稿', async ({ page }) => {
    await mockMenuData(page);
    await mockOrderDetail(page);
    await page.goto('/orders/order-1');
    await page.getByRole('button', { name: '修改订单' }).click();

    await expect(page).toHaveURL(/\/menu\?date=2026-10-08&meal=lunch&orderId=order-1/);
    await expect(page.getByRole('heading', { name: /共享菜单 · 午餐菜品/ })).toBeVisible();
    await expect(page.getByText('已选 1 道菜')).toBeVisible();
    await expect(page.getByRole('button', { name: '取消选择香煎三文鱼' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

test.describe('用餐评价', () => {
  test('未记录用餐结果时不给表单，只说明前置条件', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page);
    await page.goto('/orders/order-1');
    await expect(page.getByText('管理员记录本餐「已用餐」后，就可以来评价了。')).toBeVisible();
    await expect(page.getByRole('button', { name: '提交评价' })).toHaveCount(0);
  });

  test('已用餐后可提交评价，请求体包含四项字段', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page, { ...orderDetailFixture, mealResult: 'EATEN' });
    const reviewBodies: unknown[] = [];
    await page.route('**/api/v1/orders/order-1/review', (route) => {
      reviewBodies.push(route.request().postDataJSON());
      return route.fulfill({
        status: 201,
        json: {
          data: {
            tasteScore: 4,
            satiety: 'JUST_RIGHT',
            eatAgain: true,
            comment: '很好吃',
            orderId: 'order-1',
            updatedAt: '2026-10-08T05:00:00.000Z',
          },
        },
      });
    });

    await page.goto('/orders/order-1');
    await expect(page.getByText('本餐已用餐')).toBeVisible();

    // antd Rate 的星星由绝对定位的透明层组成，直接点击不可靠（只有 hover 效果、值不变）：
    // 使用 antd Rate 原生支持的键盘操作（聚焦后按方向键）
    const submitButton = page.getByRole('button', { name: '提交评价' });
    await page.locator('.ant-rate').focus();
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(submitButton).toBeEnabled();

    await page.getByText('刚刚好').click();
    await page.getByLabel('评价内容').fill('很好吃');
    await submitButton.click();

    await expect(page.getByText('评价已提交')).toBeVisible();
    expect(reviewBodies[0]).toMatchObject({
      tasteScore: 4,
      satiety: 'JUST_RIGHT',
      eatAgain: true,
      comment: '很好吃',
    });
  });

  test('超过 24 小时的评价只读', async ({ page }) => {
    await mockSession(page, memberSession);
    await mockOrderDetail(page, {
      ...orderDetailFixture,
      mealResult: 'EATEN',
      review: {
        tasteScore: 5,
        satiety: 'JUST_RIGHT',
        eatAgain: true,
        comment: '还想吃',
        createdAt: '2026-10-05T02:00:00.000Z',
        updatedAt: '2026-10-05T02:00:00.000Z',
      },
    });
    await page.goto('/orders/order-1');

    await expect(page.getByText('还想吃')).toBeVisible();
    await expect(page.getByText('评价提交已超过 24 小时，不能再修改。')).toBeVisible();
    await expect(page.getByRole('button', { name: '更新评价' })).toHaveCount(0);
  });
});
