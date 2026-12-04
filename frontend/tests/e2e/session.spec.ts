import { expect, test } from '@playwright/test';
import {
  adminSession,
  memberSession,
  menuEditorSession,
  mockMe,
  mockSession,
  mockSystemStatus,
} from './helpers';

/**
 * Phase 2 门禁：启动编排、守卫跳转、权限区分、会话过期与退出清理。
 * 全部通过 page.route 模拟后端状态，无需运行后端。
 */

test.describe('启动编排与入口跳转', () => {
  test('未初始化：访问根路径落到 /admin/setup', async ({ page }) => {
    await mockSession(page, null, { setupRequired: true });
    await page.goto('/');
    await expect(page).toHaveURL(/\/admin\/setup$/);
    await expect(page.getByRole('heading', { name: '首次初始化' })).toBeVisible();
  });

  test('已初始化未登录：访问根路径落到 /join', async ({ page }) => {
    await mockSession(page, null);
    await page.goto('/');
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByRole('heading', { name: '今天吃什么' })).toBeVisible();
    await expect(page.getByLabel('邀请码')).toBeVisible();
  });

  test('未登录访问受保护路由回到 /join；管理端则原地显示管理员登录', async ({ page }) => {
    await mockSession(page, null);
    // /admin 由 AdminGate 原地渲染登录/初始化，不再跳转到 /join
    await page.goto('/admin/orders');
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(page.getByRole('heading', { name: '管理员登录' })).toBeVisible();
    // 成员端受保护路由仍然回到 /join
    await page.goto('/manage/dishes');
    await expect(page).toHaveURL(/\/join$/);
  });

  test('系统状态不可用时展示可重试错误页', async ({ page }) => {
    await page.route('**/api/v1/system/status', (route) =>
      route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: '服务暂不可用' } } }),
    );
    await mockMe(page, null);
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('无法连接服务');
  });
});

test.describe('角色与权限守卫', () => {
  test('家庭成员可进入家庭端并查看账号信息', async ({ page }) => {
    await mockSession(page, memberSession);
    await page.goto('/me');

    await expect(page.getByText(memberSession.nickname)).toBeVisible();
    await expect(page.getByText('家庭成员')).toBeVisible();
    await expect(page.getByText('未开启')).toBeVisible(); // 菜单编辑权限
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
  });

  test('普通成员访问管理端：展示权限提示而非重定向', async ({ page }) => {
    await mockSession(page, memberSession);
    await page.goto('/admin');
    await expect(page.getByText('需要管理员权限')).toBeVisible();
    await expect(page).toHaveURL(/\/admin$/);
  });

  test('管理员可进入工作台（桌面侧栏可见）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockSession(page, adminSession);
    await page.goto('/admin');
    // 工作台已是真实页面（Phase 6 交付）：无数据时呈现加载/错误态；
    // 此处只验证权限放行与桌面侧栏结构，页面内容由 admin.spec.ts 覆盖
    await expect(page.getByRole('navigation', { name: '管理导航' })).toHaveCount(1);
    await expect(page.getByText('需要管理员权限')).toHaveCount(0);
  });

  test('canEditMenu 成员可进入菜品池', async ({ page }) => {
    await mockSession(page, menuEditorSession);
    await page.goto('/manage/dishes');
    // 有编辑权限即通过守卫进入管理端壳（页面内容与数据由 manage.spec.ts 覆盖）
    await expect(page.getByRole('navigation', { name: '管理导航' })).toBeVisible();
    await expect(page.getByText('没有菜单编辑权限')).toHaveCount(0);
  });

  test('普通成员访问菜品池被拒', async ({ page }) => {
    await mockSession(page, memberSession);
    await page.goto('/manage/dishes');
    await expect(page.getByText('没有菜单编辑权限')).toBeVisible();
  });

  test('/manage 索引重定向到菜品池', async ({ page }) => {
    await mockSession(page, adminSession);
    await page.goto('/manage');
    await expect(page).toHaveURL(/\/manage\/dishes$/);
  });
});

test.describe('会话过期与退出', () => {
  test('会话过期（401）：后续请求触发回到 /join', async ({ page }) => {
    await mockSession(page, adminSession);
    await page.goto('/me');
    await expect(page.getByText(adminSession.nickname)).toBeVisible();

    // 模拟会话在服务端失效：/auth/me 变为 401
    await page.unroute('**/api/v1/auth/me');
    await mockMe(page, null);

    await page.reload();
    await expect(page).toHaveURL(/\/join$/);
  });

  test('退出登录：确认后清理并回到 /join', async ({ page }) => {
    // 退出后 /auth/me 必须返回 401：否则会被判定为仍登录并被 /join 送回管理端
    const state = { loggedIn: true };
    await mockSystemStatus(page, { setupRequired: false });
    await page.route('**/api/v1/auth/me', (route) =>
      state.loggedIn
        ? route.fulfill({ json: { data: adminSession } })
        : route.fulfill({
            status: 401,
            json: { error: { code: 'UNAUTHENTICATED', message: '已退出登录', requestId: 'e2e' } },
          }),
    );
    await page.route(/\/api\/v1\/notifications(\?|$)/, (route) =>
      route.fulfill({ json: { data: { items: [], unreadCount: 0 } } }),
    );
    await page.route('**/api/v1/auth/logout', (route) => {
      state.loggedIn = false;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/me');
    await expect(page.getByText(adminSession.nickname)).toBeVisible();

    await page.getByRole('button', { name: '退出登录' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: '退出登录' })
      .click();

    await expect(page).toHaveURL(/\/join$/);
  });
});
