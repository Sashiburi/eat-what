import { expect, test } from '@playwright/test';
import { mockMenuData } from './helpers';

/**
 * Phase 3 门禁：今日页状态、点菜筛选、草稿隔离与恢复、锁定只读、确认抽屉、390px 布局。
 */

test.describe('今日页', () => {
  test('展示三餐状态：已锁定未点餐 / 待点餐 / 已点餐', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/');

    await expect(page.getByRole('heading', { name: '今天想吃什么？' })).toBeVisible();
    await expect(page.getByText('早餐 · 提醒 07:00')).toBeVisible();
    await expect(page.getByText('午餐 · 提醒 09:30')).toBeVisible();
    await expect(page.getByText('晚餐 · 提醒 15:30')).toBeVisible();

    // 早餐：锁定且未点餐 → 状态标签而非「去点菜」
    await expect(page.getByText('已锁定')).toBeVisible();
    // 午餐：可点 → 出现「去点菜」
    await expect(page.getByRole('button', { name: '去点菜' })).toBeVisible();
    // 晚餐：已有订单 → 状态标签 + 修改入口，摘要来自订单详情
    await expect(page.getByText('已点餐')).toBeVisible();
    await expect(page.getByText('番茄炖牛腩')).toBeVisible();
    // 共享菜单：入口进入订单详情（在那里加菜 / 删菜）
    await expect(page.getByRole('button', { name: '查看菜单' })).toBeVisible();
  });

  test('点击「去点菜」进入点菜页并携带日期与餐次', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/');
    await page.getByRole('button', { name: '去点菜' }).click();

    await expect(page).toHaveURL(/\/menu\?date=2026-10-08&meal=lunch/);
    await expect(page.getByRole('heading', { name: '午餐菜品' })).toBeVisible();
  });
});

test.describe('点菜页', () => {
  test('选择菜品后计数与按钮状态实时更新', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');

    await expect(page.getByText('至少选 1 道菜')).toBeVisible();
    await expect(page.getByRole('button', { name: '确认点菜' })).toBeDisabled();

    await page.getByRole('button', { name: '选择香煎三文鱼' }).click();
    await expect(page.getByText('已选 1 道菜')).toBeVisible();
    await expect(page.getByRole('button', { name: '确认点菜' })).toBeEnabled();

    await page.getByRole('button', { name: '选择清炒时蔬' }).click();
    await expect(page.getByText('已选 2 道菜')).toBeVisible();

    await page.getByRole('button', { name: '取消选择清炒时蔬' }).click();
    await expect(page.getByText('已选 1 道菜')).toBeVisible();
  });

  test('草稿按餐次隔离，刷新后仍然保留（sessionStorage）', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');
    await page.getByRole('button', { name: '选择香煎三文鱼' }).click();
    await expect(page.getByText('已选 1 道菜')).toBeVisible();

    // 切到晚餐：草稿独立
    await page.getByRole('button', { name: '晚餐' }).click();
    await expect(page.getByText('至少选 1 道菜')).toBeVisible();

    // 切回午餐：选择保留
    await page.getByRole('button', { name: '午餐' }).click();
    await expect(page.getByText('已选 1 道菜')).toBeVisible();

    // 刷新后仍保留
    await page.reload();
    await expect(page.getByText('已选 1 道菜')).toBeVisible();
  });

  test('无有效 meal 参数时回退到午餐且类型为「全部」', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08');
    await expect(page.getByRole('heading', { name: '午餐菜品' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^全部/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('锁定餐次只读：提示条、禁用选择、隐藏确认入口', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=breakfast');

    await expect(
      page.getByText('该餐次订单日已过，不可再点菜或修改'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '选择南瓜小米粥' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '已锁定，不可点菜' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '确认点菜' })).toHaveCount(0);
  });

  test('类型筛选：切换后列表变化，「全部」可恢复', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');

    await expect(page.getByText('香煎三文鱼')).toBeVisible();
    await expect(page.getByText('清炒时蔬')).toBeVisible();

    await page.getByRole('button', { name: '蔬菜' }).click();
    await expect(page.getByText('清炒时蔬')).toBeVisible();
    await expect(page.getByText('香煎三文鱼')).toHaveCount(0);

    await page.getByRole('button', { name: /^全部 \(3\)$/ }).click();
    await expect(page.getByText('香煎三文鱼')).toBeVisible();
  });

  test('确认抽屉展示已选清单并支持备注与移除', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');
    await page.getByRole('button', { name: '选择香煎三文鱼' }).click();
    await page.getByRole('button', { name: '确认点菜' }).click();

    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('香煎三文鱼')).toBeVisible();
    await expect(drawer.getByText('订单日当天 24 点后自动锁定，锁定后不可修改或取消')).toBeVisible();

    await drawer.getByRole('button', { name: '移除香煎三文鱼' }).click();
    await expect(drawer.getByText('还没有选择菜品')).toBeVisible();
  });

  test('390px：点菜页无横向滚动', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockMenuData(page);
    await page.goto('/menu?date=2026-10-08&meal=lunch');
    await expect(page.getByRole('heading', { name: '午餐菜品' })).toBeVisible();

    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});
