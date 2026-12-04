import { expect, test, type Page } from '@playwright/test';
import { adminSession, mockDashboard, mockSystemStatus } from './helpers';

/**
 * `/admin` 作为管理员入口（需求变更）：
 * - 未登录 + 未设置凭据 → 「初始化管理员账号」（令牌 + 昵称 + 用户名 + 密码）
 * - 未登录 + 已设置凭据 → 「管理员登录」（用户名 + 密码）
 * - 已登录管理员 → 管理端工作台
 * 未登录时**不再跳转到 /join**，而是原地渲染表单。
 */
const unauthorized = {
  status: 401,
  json: { error: { code: 'UNAUTHENTICATED', message: '会话无效或已过期', requestId: 'e2e' } },
};

/**
 * 管理员入口的会话模拟：**单一** /auth/me handler（多个 handler 会互相竞争，
 * 导致登录后仍被判定为未登录），并拦截铃铛轮询，避免未拦截请求打回 /join。
 */
async function mockEntrySession(
  page: Page,
  options: { needsInit: boolean; state: { loggedIn: boolean } },
) {
  await mockSystemStatus(page, {
    setupRequired: false,
    adminCredentialsRequired: options.needsInit,
  });
  await page.route('**/api/v1/auth/me', (route) =>
    options.state.loggedIn
      ? route.fulfill({ json: { data: adminSession } })
      : route.fulfill(unauthorized),
  );
  await page.route(/\/api\/v1\/notifications(\?|$)/, (route) =>
    route.fulfill({ json: { data: { items: [], unreadCount: 0 } } }),
  );
}

/** 管理端落地页所需数据，避免登录后被未拦截请求打回 /join。 */
async function mockAdminLanding(page: Page) {
  await mockDashboard(page);
  await page.route(/\/api\/v1\/orders(\?|$)/, (route) =>
    route.fulfill({ json: { data: { items: [], total: 0 } } }),
  );
}

test.describe('/admin 管理员入口', () => {
  test('未登录时停留在 /admin 并显示「初始化管理员账号」，四项必填', async ({ page }) => {
    await mockEntrySession(page, { needsInit: true, state: { loggedIn: false } });

    await page.goto('/admin');

    // 不再跳转到 /join
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: '初始化管理员账号' })).toBeVisible();
    await expect(page.getByLabel('初始化令牌')).toBeVisible();
    await expect(page.getByLabel('昵称')).toBeVisible();
    await expect(page.getByLabel('用户名')).toBeVisible();
    await expect(page.getByLabel('密码')).toBeVisible();
    // 服务端已要求初始化时，不展示「返回登录」
    await expect(page.getByRole('button', { name: '返回登录' })).toHaveCount(0);
  });

  test('初始化提交四项：令牌走请求头，昵称/用户名/密码走请求体', async ({ page }) => {
    const state = { loggedIn: false };
    await mockEntrySession(page, { needsInit: true, state });
    await mockAdminLanding(page);
    const calls: Array<{ token: string | undefined; body: Record<string, unknown> }> = [];
    await page.route('**/api/v1/auth/admin/credentials', (route) => {
      calls.push({
        token: route.request().headers()['x-setup-token'],
        body: route.request().postDataJSON() as Record<string, unknown>,
      });
      state.loggedIn = true;
      return route.fulfill({ status: 201, json: { data: adminSession } });
    });

    await page.goto('/admin');
    await page.getByLabel('初始化令牌').fill('a'.repeat(24));
    await page.getByLabel('昵称').fill('大聪明他爹');
    await page.getByLabel('用户名').fill('dacongming');
    await page.getByLabel('密码').fill('eatwhat2026');
    await page.getByRole('button', { name: '完成初始化并登录' }).click();

    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.token).toBe('a'.repeat(24));
    expect(calls[0]?.body).toMatchObject({
      nickname: '大聪明他爹',
      username: 'dacongming',
      password: 'eatwhat2026',
    });
    // 初始化成功后原地进入管理端
    await expect(page.getByRole('heading', { name: '初始化管理员账号' })).toHaveCount(0);
    await expect(page.getByText('工作台').first()).toBeVisible();
  });

  test('已有凭据时显示登录表单，登录成功后原地进入管理端', async ({ page }) => {
    const state = { loggedIn: false };
    await mockEntrySession(page, { needsInit: false, state });
    await mockAdminLanding(page);
    const bodies: Array<Record<string, unknown>> = [];
    await page.route('**/api/v1/auth/login', (route) => {
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
      state.loggedIn = true;
      return route.fulfill({ json: { data: adminSession } });
    });

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: '管理员登录' })).toBeVisible();

    await page.getByLabel('用户名').fill('zhangsan');
    await page.getByLabel('密码').fill('eatwhat2026');
    await page.getByRole('button', { name: '登录' }).click();

    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({ username: 'zhangsan', password: 'eatwhat2026' });
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('button', { name: '登录' })).toHaveCount(0);
    await expect(page.getByText('工作台').first()).toBeVisible();
  });

  test('密码错误：提示统一文案（不暴露是用户名还是密码错）', async ({ page }) => {
    await mockEntrySession(page, { needsInit: false, state: { loggedIn: false } });
    await page.route('**/api/v1/auth/login', (route) => route.fulfill(unauthorized));

    await page.goto('/admin');
    await expect(page.getByRole('button', { name: '登录' })).toBeVisible();

    await page.getByLabel('用户名').fill('zhangsan');
    await page.getByLabel('密码').fill('wrong-pass1');
    await page.getByRole('button', { name: '登录' }).click();

    await expect(page.getByText('用户名或密码不正确')).toBeVisible();
  });

  test('忘记密码：可从登录切到初始化表单再切回', async ({ page }) => {
    await mockEntrySession(page, { needsInit: false, state: { loggedIn: false } });

    await page.goto('/admin');
    await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
    await page.getByRole('button', { name: '忘记密码 / 首次设置？' }).click();

    await expect(page.getByRole('heading', { name: '初始化管理员账号' })).toBeVisible();
    await page.getByRole('button', { name: '返回登录' }).click();
    await expect(page.getByRole('heading', { name: '管理员登录' })).toBeVisible();
  });

  test('旧入口 /admin/access 重定向到 /admin', async ({ page }) => {
    await mockEntrySession(page, { needsInit: false, state: { loggedIn: false } });

    await page.goto('/admin/access');

    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: '管理员登录' })).toBeVisible();
  });
});
