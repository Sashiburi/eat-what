import { expect, test } from '@playwright/test';
import { mockMenuData } from './helpers';

/**
 * Phase 7 回归：「我的」页在偏好为空时也必须正常渲染。
 * 背景：后端 `members.preferences_json` 默认值是 `{}` 且接口曾原样回显，
 * 前端拿到 undefined 后读 `.length` 导致整页白屏（错误边界只兜住异常，不修复数据形状）。
 */

test.describe('「我的」页', () => {
  test('偏好为空数组时正常渲染，不出现错误页', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/me');

    await expect(page.getByText('我的偏好')).toBeVisible();
    await expect(page.getByLabel('添加口味标签（≤20 项，每项 ≤20 字）')).toBeVisible();
    await expect(page.getByLabel('添加常用备注（≤20 项，每项 ≤30 字）')).toBeVisible();
    await expect(page.getByRole('button', { name: '保存偏好' })).toBeDisabled();
    await expect(page.getByText('页面出了点问题')).toHaveCount(0);
  });

  test('添加偏好后保存，请求体为完整数组', async ({ page }) => {
    await mockMenuData(page);
    const bodies: unknown[] = [];
    await page.route('**/api/v1/preferences', (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { tasteTags: ['清淡'], commonNotes: ['少油'] } } });
    });

    await page.goto('/me');
    await page.getByLabel('添加口味标签（≤20 项，每项 ≤20 字）').fill('清淡');
    await page.keyboard.press('Enter');
    await page.getByLabel('添加常用备注（≤20 项，每项 ≤30 字）').fill('少油');
    await page.keyboard.press('Enter');

    const save = page.getByRole('button', { name: '保存偏好' });
    await expect(save).toBeEnabled();
    await save.click();

    await expect(page.getByText('偏好已保存')).toBeVisible();
    expect(bodies[0]).toEqual({ tasteTags: ['清淡'], commonNotes: ['少油'] });
  });

  test('提醒入口跳转到提醒页', async ({ page }) => {
    await mockMenuData(page);
    await page.goto('/me');
    await page.getByRole('button', { name: '站内提醒' }).click();
    await expect(page).toHaveURL(/\/notifications$/);
  });
});
