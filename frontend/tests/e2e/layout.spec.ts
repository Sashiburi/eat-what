import { expect, test } from '@playwright/test';
import { adminSession, memberSession, mockMenuData, mockSession } from './helpers';

/**
 * Phase 1 布局基线（plan.md 门禁）：
 * 320px 无横向滚动；固定栏不遮挡内容；导航键盘可达且焦点可见；桌面侧栏切换。
 * 这些断言依赖真实排版引擎，jsdom 无法覆盖。
 *
 * 注意：
 * - 成员端页面会请求业务数据，统一用 mockMenuData 构造稳定数据（Phase 3 起）；
 * - 管理端当前为占位页，不发业务请求，仅需会话模拟；
 * - Playwright 的 getByRole 默认只匹配可见元素，被媒体查询隐藏的导航不会出现在查询结果中。
 */

const mobileViewports = [
  { name: '320px（最小支持宽度）', width: 320, height: 640 },
  { name: '375px（主要设计基准）', width: 375, height: 812 },
  { name: '430px（大屏手机）', width: 430, height: 932 },
];

async function assertNoHorizontalScroll(page: import('@playwright/test').Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

test.describe('家庭成员端布局', () => {
  for (const vp of mobileViewports) {
    test(`${vp.name}：无横向滚动、底部导航四项可见、内容不被遮挡`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await mockMenuData(page);
      await page.goto('/');

      await assertNoHorizontalScroll(page);

      const nav = page.getByRole('navigation', { name: '主导航' });
      await expect(nav).toBeVisible();
      await expect(nav.getByRole('link')).toHaveCount(4);

      const paddingBottom = await page
        .locator('main')
        .evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingBottom));
      expect(paddingBottom).toBeGreaterThanOrEqual(60);
    });
  }

  test('768px（平板）：仍为底部导航且无横向滚动', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await mockMenuData(page);
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
    await assertNoHorizontalScroll(page);
  });

  test('键盘 Tab 聚焦导航链接时显示焦点环', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockMenuData(page);
    await page.goto('/');

    const firstLink = page.getByRole('navigation', { name: '主导航' }).getByRole('link').first();
    await expect(firstLink).toBeVisible();
    await page.keyboard.press('Tab'); // 进入键盘交互模式，使 :focus-visible 生效
    await firstLink.focus();
    const outlineWidth = await firstLink.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).outlineWidth),
    );
    expect(outlineWidth).toBeGreaterThanOrEqual(2);
  });

  test('点击底部导航可切换路由且激活态跟随', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockMenuData(page);
    await page.goto('/');

    const nav = page.getByRole('navigation', { name: '主导航' });
    const menuLink = nav.getByRole('link', { name: /点菜/ });
    await expect(menuLink).toBeVisible();
    await menuLink.click();

    await expect(page).toHaveURL(/\/menu$/);
    await expect(menuLink).toHaveAttribute('aria-current', 'page');
    await assertNoHorizontalScroll(page);
  });
});

test.describe('管理端布局', () => {
  test('1280px：仅桌面侧栏可见（底部导航被 lg:hidden 隐藏）、无横向滚动', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockSession(page, adminSession);
    await page.goto('/admin');

    const navs = page.getByRole('navigation', { name: '管理导航' });
    await expect(navs).toHaveCount(1); // 不可见元素不参与 getByRole 匹配
    const sideNav = navs.first();
    await expect(sideNav).toBeVisible();
    const sideNavBox = await sideNav.boundingBox();
    expect(sideNavBox?.width).toBeGreaterThanOrEqual(160);

    await assertNoHorizontalScroll(page);
  });

  test('1024px（断点）：切换为侧栏布局', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await mockSession(page, adminSession);
    await page.goto('/admin');
    const navs = page.getByRole('navigation', { name: '管理导航' });
    await expect(navs).toHaveCount(1);
    const sideNavBox = await navs.first().boundingBox();
    expect(sideNavBox?.width).toBeGreaterThanOrEqual(160);
  });

  test('375px：管理端退化为可见的底部导航四项', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockSession(page, adminSession);
    await page.goto('/admin/orders');

    const navs = page.getByRole('navigation', { name: '管理导航' });
    await expect(navs).toHaveCount(1); // 仅底部导航可见（侧栏 hidden）
    const bottomNav = navs.first();
    await expect(bottomNav.getByRole('link')).toHaveCount(4);
    await expect(bottomNav.getByRole('link', { name: /订单/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await assertNoHorizontalScroll(page);
  });
});

test.describe('组件画廊', () => {
  test('375px：画廊可访问且无横向滚动', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockSession(page, memberSession);
    await page.goto('/dev/gallery');
    await expect(page.getByRole('heading', { name: '组件画廊' })).toBeVisible();
    await expect(page.getByText('待点餐')).toBeVisible();
    await assertNoHorizontalScroll(page);
  });
});
