import type { Page } from '@playwright/test';

/**
 * E2E 数据模拟：用 page.route 拦截真实网络，构造后端各类状态，
 * 无需运行后端即可验证会话、路由、布局与点菜流程（Phase 2/3 门禁使用）。
 */

export const systemStatus = {
  setupRequired: false,
  /** 默认已完成管理员凭据设置；需要引导初始化的用例把它覆盖为 true */
  adminCredentialsRequired: false,
  serverDate: '2026-10-08',
  serverTime: '2026-10-08T08:00:00.000Z',
  timezone: 'Asia/Shanghai',
  apiVersion: '1',
};

export const adminSession = {
  id: 'admin-1',
  familyId: 'family-1',
  nickname: '大聪明他爹',
  role: 'admin',
  canEditMenu: true,
};

export const memberSession = {
  id: 'member-1',
  familyId: 'family-1',
  nickname: '小明',
  role: 'member',
  canEditMenu: false,
};

export const menuEditorSession = {
  id: 'member-2',
  familyId: 'family-1',
  nickname: '妈妈',
  role: 'member',
  canEditMenu: true,
};

type MemberSession = typeof adminSession | typeof memberSession | typeof menuEditorSession;

export async function mockSystemStatus(page: Page, overrides: Partial<typeof systemStatus> = {}) {
  await page.route('**/api/v1/system/status', (route) =>
    route.fulfill({ json: { data: { ...systemStatus, ...overrides } } }),
  );
}

/** member 传 null 表示未登录（401 UNAUTHENTICATED）。 */
export async function mockMe(page: Page, member: MemberSession | null) {
  await page.route('**/api/v1/auth/me', (route) =>
    member
      ? route.fulfill({ json: { data: member } })
      : route.fulfill({
          status: 401,
          json: {
            error: { code: 'UNAUTHENTICATED', message: '会话无效或已过期', requestId: 'e2e' },
          },
        }),
  );
}

/** 一次性完成 system/status 与 auth/me 的模拟，并拦截顶栏铃铛的提醒轮询。 */
export async function mockSession(
  page: Page,
  member: MemberSession | null,
  statusOverrides: Partial<typeof systemStatus> = {},
) {
  await mockSystemStatus(page, statusOverrides);
  await mockMe(page, member);
  // 顶栏提醒铃铛会轮询 /notifications：必须拦截，否则未拦截的请求会打到本地后端
  // 返回 401，触发全局会话失效跳转（用例会随机跳到 /join）。
  await page.route(/\/api\/v1\/notifications(\?|$)/, (route) =>
    route.fulfill({ json: { data: { items: [], unreadCount: 0 } } }),
  );
}

export async function mockLogout(page: Page) {
  await page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
}

/* ── 今日页 / 点菜页数据 ─────────────────────────────────────────────────── */

export const dashboardFixture = {
  date: '2026-10-08',
  meals: [
    {
      mealType: 'breakfast',
      orderDate: '2026-10-08',
      isLocked: true,
      availableDishCount: 1,
      order: null,
    },
    {
      mealType: 'lunch',
      orderDate: '2026-10-08',
      isLocked: false,
      availableDishCount: 3,
      order: null,
    },
    {
      mealType: 'dinner',
      orderDate: '2026-10-08',
      isLocked: false,
      availableDishCount: 3,
      order: { id: 'order-1', status: 'PLACED', version: 1, isLocked: false },
    },
  ],
};

export const orderDetailFixture = {
  id: 'order-1',
  memberId: 'member-1',
  memberNickname: '大聪明他爹',
  orderDate: '2026-10-08',
  mealType: 'dinner',
  status: 'PLACED',
  locked: false,
  mealResult: null,
  mealResultNote: null,
  mealResultAt: null,
  mealResultBy: null,
  note: '',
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
  items: [
    { id: 'item-1', dishId: 'dish-beef', dishName: '番茄炖牛腩', quantity: 1, selectedOptions: [] },
    { id: 'item-2', dishId: 'dish-veg', dishName: '蒜蓉西兰花', quantity: 2, selectedOptions: [] },
  ],
  version: 1,
  submittedAt: '2026-10-08T01:00:00.000Z',
  lastModifiedAt: '2026-10-08T01:00:00.000Z',
  lastModifiedBy: 'member-1',
  lastModifiedByNickname: null,
  cancelledAt: null,
  cancelReason: null,
  review: null,
};

const baseDish = {
  familyId: 'family-1',
  imageId: null,
  imageUrl: null,
  description: '',
  ingredients: [],
  tasteTags: [],
  nutritionTags: [],
  options: [],
  prepMinutes: 20,
  displayOrder: 0,
  recommended: false,
  status: 'ACTIVE',
  adminNote: '',
  version: 1,
};

export const dishFixtures = [
  {
    ...baseDish,
    id: 'dish-congee',
    name: '南瓜小米粥',
    applicableMeals: ['breakfast'],
    dishTypes: [{ id: 'type-staple', name: '主食' }],
  },
  {
    ...baseDish,
    id: 'dish-salmon',
    name: '香煎三文鱼',
    applicableMeals: ['lunch', 'dinner'],
    dishTypes: [{ id: 'type-fish', name: '鱼类' }],
  },
  {
    ...baseDish,
    id: 'dish-greens',
    name: '清炒时蔬',
    applicableMeals: ['lunch', 'dinner'],
    dishTypes: [{ id: 'type-vegetable', name: '蔬菜' }],
  },
  {
    ...baseDish,
    id: 'dish-beef',
    name: '番茄炖牛腩',
    applicableMeals: ['lunch', 'dinner'],
    dishTypes: [{ id: 'type-beef', name: '牛肉' }],
  },
];

export const dishTypeFixtures = [
  { id: 'type-vegetable', name: '蔬菜', displayOrder: 0, status: 'ACTIVE', availableDishCount: 1, version: 1 },
  { id: 'type-fish', name: '鱼类', displayOrder: 1, status: 'ACTIVE', availableDishCount: 1, version: 1 },
  { id: 'type-beef', name: '牛肉', displayOrder: 2, status: 'ACTIVE', availableDishCount: 1, version: 1 },
  { id: 'type-staple', name: '主食', displayOrder: 3, status: 'ACTIVE', availableDishCount: 1, version: 1 },
];

/**
 * 与后端 `GET /family` 的**真实响应**保持一致（Phase 7 联调校正）：
 * - mealSettings 是数组，且只包含已存在的餐次；
 * - 不返回邀请码（仅在 rotate 响应中出现）与通知设置（在 GET /auth/me）。
 * 若这里再写成「更顺手」的结构，E2E 会重新掩盖真实的契约差异。
 */
export const familyFixture = {
  id: 'family-1',
  name: '喵屋',
  timezone: 'Asia/Shanghai',
  version: 3,
  mealSettings: [
    { mealType: 'breakfast', reminderTimes: ['07:00'], version: 1 },
    { mealType: 'lunch', reminderTimes: ['09:30'], version: 1 },
    { mealType: 'dinner', reminderTimes: ['15:30'], version: 1 },
  ],
  members: [{ id: 'member-1', nickname: '小明', role: 'member', canEditMenu: false }],
};

export async function mockDashboard(page: Page, dashboard = dashboardFixture) {
  await page.route('**/api/v1/dashboard**', (route) =>
    route.fulfill({ json: { data: dashboard } }),
  );
}

export async function mockOrderDetail(page: Page, order = orderDetailFixture) {
  await page.route('**/api/v1/orders/*', (route) => route.fulfill({ json: { data: order } }));
}

/** 菜品列表：按 mealType 与 dishTypeId 过滤，行为与后端一致。 */
export async function mockDishes(page: Page, dishes = dishFixtures) {
  await page.route('**/api/v1/dishes?**', (route) => {
    const url = new URL(route.request().url());
    const mealType = url.searchParams.get('mealType');
    const dishTypeId = url.searchParams.get('dishTypeId');
    let items = dishes;
    if (mealType) items = items.filter((dish) => dish.applicableMeals.includes(mealType));
    if (dishTypeId) {
      items = items.filter((dish) => dish.dishTypes.some((type) => type.id === dishTypeId));
    }
    return route.fulfill({ json: { data: { items, total: items.length } } });
  });
}

export async function mockDishTypes(page: Page, types = dishTypeFixtures) {
  await page.route('**/api/v1/dish-types**', (route) =>
    route.fulfill({ json: { data: types } }),
  );
}

export async function mockFamily(page: Page, family = familyFixture) {
  await page.route('**/api/v1/family', (route) => route.fulfill({ json: { data: family } }));
}

/**
 * 偏好接口的**规范化**结构（GET /preferences）。
 * 后端存储默认是 `{}` 并曾直接回显 → 前端拿到 undefined 导致白屏，故这里必须模拟真实形状。
 */
export async function mockPreferences(
  page: Page,
  preferences: { tasteTags: string[]; commonNotes: string[] } = { tasteTags: [], commonNotes: [] },
) {
  await page.route('**/api/v1/preferences', (route) =>
    route.fulfill({ json: { data: preferences } }),
  );
}

/** 点菜页/今日页所需的全部数据（含已登录成员）。 */
export async function mockMenuData(
  page: Page,
  options: {
    member?: MemberSession;
    dashboard?: typeof dashboardFixture;
    dishes?: typeof dishFixtures;
    dishTypes?: typeof dishTypeFixtures;
  } = {},
) {
  await mockSession(page, options.member ?? memberSession);
  await mockDashboard(page, options.dashboard ?? dashboardFixture);
  await mockOrderDetail(page);
  await mockDishes(page, options.dishes ?? dishFixtures);
  await mockDishTypes(page, options.dishTypes ?? dishTypeFixtures);
  await mockFamily(page);
  await mockPreferences(page);
}
