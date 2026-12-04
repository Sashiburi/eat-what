import { expect, test, type Page } from '@playwright/test';
import {
  dishFixtures,
  dishTypeFixtures,
  menuEditorSession,
  mockMenuData,
} from './helpers';

/**
 * Phase 5 门禁：空餐次/类型不能提交、图片预检拦截、版本冲突保留输入、
 * 被引用图片不可删除、停用菜品从成员新订单消失（后者由后端查询保证，这里验证管理端入口）。
 */

// 数组字面量推断为联合类型，spread 后属性会变可选，这里显式断言元素类型
const inactiveDish = {
  ...dishFixtures[0],
  id: 'dish-old',
  name: '停用的老菜',
  status: 'INACTIVE',
} as (typeof dishFixtures)[number];

const imageFixtures = {
  items: [
    {
      dishImageId: 'img-used',
      url: '/uploads/dish-images/used.webp',
      originalName: 'used.webp',
      size: 2048,
      width: 800,
      height: 600,
      referenceCount: 2,
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      dishImageId: 'img-free',
      url: '/uploads/dish-images/free.webp',
      originalName: 'free.webp',
      size: 1024,
      width: 400,
      height: 300,
      referenceCount: 0,
      createdAt: '2026-10-02T00:00:00.000Z',
    },
  ],
  page: 1,
  pageSize: 20,
  total: 2,
};

async function mockImageLibrary(page: Page, payload = imageFixtures) {
  const requests: string[] = [];
  await page.route(/\/api\/v1\/dish-images(\?|$)/, (route) => {
    requests.push(route.request().method());
    if (route.request().method() === 'POST') {
      return route.fulfill({
        status: 201,
        json: {
          data: {
            dishImageId: 'img-new',
            url: '/uploads/dish-images/new.webp',
            width: 800,
            height: 600,
            size: 4096,
            referenceCount: 0,
          },
        },
      });
    }
    return route.fulfill({ json: { data: payload } });
  });
  return requests;
}

/** antd Segmented / Radio 的 input 不可见，用 label 文本点击。 */
async function clickSegmented(page: Page, label: string) {
  await page.locator('.ant-segmented-item', { hasText: label }).click();
}

test.describe('菜品管理', () => {
  test('列表包含停用菜品，并可切换状态筛选', async ({ page }) => {
    await mockMenuData(page, {
      member: menuEditorSession,
      dishes: [...dishFixtures, inactiveDish],
    });
    await page.goto('/manage/dishes');

    await expect(page.getByText('香煎三文鱼')).toBeVisible();
    await expect(page.getByText('停用的老菜')).toBeVisible();

    await clickSegmented(page, '启用中');
    await expect(page.getByText('香煎三文鱼')).toBeVisible();
    await expect(page.getByText('停用的老菜')).toHaveCount(0);

    await clickSegmented(page, '已停用');
    await expect(page.getByText('停用的老菜')).toBeVisible();
    await expect(page.getByText('香煎三文鱼')).toHaveCount(0);
  });

  test('新建菜品：必填校验阻止提交，填写后提交正确请求体', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    const bodies: unknown[] = [];
    await page.route(/\/api\/v1\/dishes(\?|$)/, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return route.fulfill({
        status: 201,
        json: { data: { ...dishFixtures[1], id: 'dish-new', name: '清蒸鲈鱼' } },
      });
    });

    await page.goto('/manage/dishes');
    await page.getByRole('button', { name: '新建菜品' }).click();

    const drawer = page.getByRole('dialog');
    const submit = drawer.getByRole('button', { name: '创建菜品' });
    await expect(submit).toBeDisabled();
    await expect(drawer.getByText('请填写菜品名称')).toBeVisible();

    await drawer.getByLabel('菜品名称').fill('清蒸鲈鱼');
    await expect(drawer.getByText('至少选择一个适用餐次')).toBeVisible();
    await expect(submit).toBeDisabled();

    await drawer.getByText('午餐', { exact: true }).click();
    await expect(drawer.getByText('至少选择一个菜品类型')).toBeVisible();
    await expect(submit).toBeDisabled();

    // antd Select 的 aria-label 同时存在于容器与内部 input，需用 combobox 角色定位
    await drawer.getByRole('combobox', { name: '菜品类型' }).click();
    await page.locator('.ant-select-item-option', { hasText: '鱼类' }).click();
    await page.keyboard.press('Escape');
    await expect(submit).toBeEnabled();

    await submit.click();
    await expect(page.getByText('菜品已创建')).toBeVisible();
    expect(bodies[0]).toMatchObject({
      name: '清蒸鲈鱼',
      applicableMeals: ['lunch'],
      dishTypeIds: ['type-fish'],
      imageId: null,
    });
  });

  test('编辑遇到版本冲突：提示并保留已填写内容', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    await page.route(/\/api\/v1\/dishes\/dish-salmon$/, (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      return route.fulfill({
        status: 409,
        json: {
          error: { code: 'RESOURCE_VERSION_CONFLICT', message: 'conflict', requestId: 'e2e' },
        },
      });
    });

    await page.goto('/manage/dishes');
    await page.getByRole('button', { name: '编辑' }).nth(1).click();

    const drawer = page.getByRole('dialog');
    await expect(drawer.getByLabel('菜品名称')).toHaveValue('香煎三文鱼');
    await drawer.getByLabel('菜品名称').fill('香煎三文鱼（改）');
    await drawer.getByRole('button', { name: '保存修改' }).click();

    await expect(drawer.getByText('内容已被他人更新，请刷新后重试')).toBeVisible();
    await expect(drawer.getByLabel('菜品名称')).toHaveValue('香煎三文鱼（改）');
  });

  test('复制与停用：请求路径与 version 正确', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    const duplicateCalls: string[] = [];
    const deactivateBodies: unknown[] = [];

    await page.route(/\/api\/v1\/dishes\/[^/]+\/duplicate$/, (route) => {
      duplicateCalls.push(route.request().url());
      return route.fulfill({
        status: 201,
        json: { data: { ...dishFixtures[1], id: 'dish-copy', name: '香煎三文鱼（副本）' } },
      });
    });
    await page.route(/\/api\/v1\/dishes\/[^/]+\/deactivate$/, (route) => {
      deactivateBodies.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { id: 'dish-salmon', status: 'INACTIVE', version: 2 } } });
    });

    await page.goto('/manage/dishes');
    await page.getByRole('button', { name: '复制' }).nth(1).click();
    await expect(page.getByText('已复制为「香煎三文鱼（副本）」')).toBeVisible();
    expect(duplicateCalls[0]).toContain('/dishes/dish-salmon/duplicate');

    await page.getByRole('button', { name: '停用' }).nth(1).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('停用后家庭成员不再能在新订单里选到它')).toBeVisible();
    await modal.getByRole('button', { name: '停用' }).click();

    await expect(page.getByText('菜品已停用')).toBeVisible();
    expect(deactivateBodies[0]).toMatchObject({ version: 1 });
  });
});

test.describe('菜品类型管理', () => {
  test('新建类型后出现在列表', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    await page.route(/\/api\/v1\/dish-types(\?|$)/, (route) => {
      if (route.request().method() !== 'POST') {
        return route.fulfill({ json: { data: dishTypeFixtures } });
      }
      return route.fulfill({
        status: 201,
        json: {
          data: { id: 'type-soup', name: '汤羹', displayOrder: 4, status: 'ACTIVE', version: 1 },
        },
      });
    });

    await page.goto('/manage/dish-types');
    await expect(page.getByText('蔬菜')).toBeVisible();

    await page.getByLabel('新建类型名称').fill('汤羹');
    await page.getByRole('button', { name: '新建' }).click();
    await expect(page.getByText('已新建类型「汤羹」')).toBeVisible();
  });

  test('重命名带 version 提交', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    const patchBodies: unknown[] = [];
    // 列表首项是「蔬菜」（displayOrder 最小），route 必须匹配对应 id
    await page.route(/\/api\/v1\/dish-types\/type-vegetable$/, (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      patchBodies.push(route.request().postDataJSON());
      return route.fulfill({
        json: { data: { ...dishTypeFixtures[0], name: '时蔬' } },
      });
    });

    await page.goto('/manage/dish-types');
    await page.getByRole('button', { name: '编辑' }).first().click();
    await page.getByLabel('类型名称 蔬菜').fill('时蔬');
    await page.getByLabel('保存 蔬菜').click();

    await expect(page.getByText('类型已更新')).toBeVisible();
    expect(patchBodies[0]).toMatchObject({ name: '时蔬', version: 1 });
  });
});

test.describe('家庭图片库', () => {
  test('超大图片被前端预检拦截，不发起上传请求', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    const requests = await mockImageLibrary(page);

    await page.goto('/manage/dish-images');
    await page.setInputFiles('input[aria-label="选择图片文件"]', {
      name: 'big.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(2 * 1024 * 1024 + 1),
    });

    await expect(page.getByText(/图片不能超过 2MB/)).toBeVisible();
    expect(requests.filter((method) => method === 'POST')).toHaveLength(0);
  });

  test('非法格式被拦截；合法图片可上传', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    const requests = await mockImageLibrary(page);

    await page.goto('/manage/dish-images');
    await page.setInputFiles('input[aria-label="选择图片文件"]', {
      name: 'anim.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from('gif'),
    });
    await expect(page.getByText('仅支持 JPEG、PNG 或 WebP 格式的图片')).toBeVisible();

    await page.setInputFiles('input[aria-label="选择图片文件"]', {
      name: 'ok.png',
      mimeType: 'image/png',
      buffer: Buffer.from('png'),
    });
    await expect(page.getByText('图片已上传')).toBeVisible();
    expect(requests.filter((method) => method === 'POST')).toHaveLength(1);
  });

  test('被引用的图片不可删除，未被引用的可删除', async ({ page }) => {
    await mockMenuData(page, { member: menuEditorSession });
    await mockImageLibrary(page);
    const deletes: string[] = [];
    await page.route(/\/api\/v1\/dish-images\/[^/]+$/, (route) => {
      deletes.push(route.request().url());
      return route.fulfill({ json: { data: { dishImageId: 'img-free', deleted: true } } });
    });

    await page.goto('/manage/dish-images');
    await expect(page.getByText('被 2 道菜引用')).toBeVisible();
    await expect(page.getByRole('button', { name: '引用中' })).toBeDisabled();

    await page.getByRole('button', { name: '删除' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '删除' }).click();

    await expect(page.getByText('图片已删除')).toBeVisible();
    expect(deletes[0]).toContain('/dish-images/img-free');
  });
});
