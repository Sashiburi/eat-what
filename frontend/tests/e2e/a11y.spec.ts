import { expect, test } from '@playwright/test';
import { mockMenuData } from './helpers';

/**
 * Phase 7 发布门禁：动效降级、键盘可操作性与焦点恢复、最小宽度下的布局稳定。
 * 组件级无障碍（axe）由 tests/a11y.test.tsx 覆盖，这里验证真实浏览器行为。
 */

test.describe('无障碍与动效降级', () => {
  test('prefers-reduced-motion: reduce 时过渡时长被压到最低', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');

    // 该按钮带 transition-colors（常规约 150ms），降级后应为 0.01ms
    const button = page.getByRole('button', { name: '选择香煎三文鱼' });
    await expect(button).toBeVisible();
    const duration = await button.evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(Number.parseFloat(duration)).toBeLessThan(0.05);
  });

  test('确认抽屉可键盘关闭，且焦点回到触发按钮', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');
    await page.getByRole('button', { name: '选择香煎三文鱼' }).click();

    const trigger = page.getByRole('button', { name: '确认点菜' });
    await trigger.click();

    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('键盘可在菜品间移动并切换选中态', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');

    const dishButton = page.getByRole('button', { name: '选择香煎三文鱼' });
    await dishButton.focus();
    await page.keyboard.press('Enter');

    await expect(page.getByText('已选 1 道菜')).toBeVisible();
    await expect(page.getByRole('button', { name: '取消选择香煎三文鱼' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

test.describe('最小宽度布局稳定', () => {
  test('320px：抽屉打开时仍无横向滚动', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');

    await page.getByRole('button', { name: '选择香煎三文鱼' }).click();
    await page.getByRole('button', { name: '确认点菜' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });

  test('390px（iPhone 13 视口）：首页与点菜页均无横向滚动', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockMenuData(page);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: '今天想吃什么？' })).toBeVisible();
    let sizes = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.clientWidth);

    await page.goto('/menu?date=2026-10-08&meal=lunch');
    await expect(page.getByRole('heading', { name: '午餐菜品' })).toBeVisible();
    sizes = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.clientWidth);
  });
});
