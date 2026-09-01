# 今天吃什么 - 前端 SDD / 技术规格

- 文档版本：v2.0
- 技术范围：React + TypeScript + Ant Design + Tailwind CSS 手机网页
- 上游文档：[PRD-今天吃什么.md](../PRD-今天吃什么.md)
- 后端契约：[backend/spec.md](../backend/spec.md)
- 交互基线：[H5-UI-UX-Design.md](H5-UI-UX-Design.md)
- 实施计划：[plan.md](plan.md)
- 状态：SDD 设计基线，可进入实施

> 本文按 Software Design Document（SDD）流程组织：先冻结产品需求、非功能约束和前后端责任边界，再确定前端架构、状态模型和交互不变量，随后由实施计划和自动化门禁验证。页面代码、OpenAPI 生成类型、设计稿和测试不得绕过本文单独改变业务语义。

## SDD-0. 设计基线

### SDD-0.1 目标、范围与核心闭环

前端提供一套响应式 Web 应用，根据服务端会话角色展示孕妇端或管理员端。MVP 覆盖固定菜品池、今天及未来 3 天的自定义点菜、订单状态流转、站内提醒、实际用餐评价和菜品池管理。

核心闭环：

```text
管理员维护固定菜品池 -> 孕妇按服务端日期/餐次/类型选菜 -> 确认并提交订单
        -> 管理员标记已出餐 -> 管理员标记已完成 -> 孕妇评价实际用餐
```

MVP 不包含：过敏或医疗信息、套餐点菜、浏览器推送、多孕妇、多家庭切换、微信或手机号登录、离线下单、支付、采购和库存。P1 批量操作不得成为 MVP 主流程的前置依赖。

### SDD-0.2 功能需求基线

前端沿用 PRD 与后端 SDD 的 `FR-*` 标识，不创建含义重复的页面级需求编号。

| ID | 用户可见需求 | 前端验收结果 |
| --- | --- | --- |
| FR-AUTH-01 | 管理员初始化/恢复访问，孕妇使用邀请码 + 昵称加入 | 启动状态可判定；成功后按角色进入正确 Shell；失败保留可修正输入 |
| FR-AUTH-02 | 使用 HttpOnly 会话 Cookie 访问 API | 所有请求携带 Cookie；前端存储、日志和埋点中不存在 token 或邀请码 |
| FR-DISH-01 | 管理员维护长期固定菜品池 | 新增、编辑、复制、启停后缓存精确失效，孕妇下次查询立即看到结果 |
| FR-DISH-02 | 菜品至少适用一个餐次 | 管理表单阻止空选择；孕妇端只展示当前餐次可选菜品 |
| FR-DISH-03 | 菜品关联家庭自定义类型 | 类型可维护且可多选；点菜页按当前餐次与单个类型筛选，“全部”为本地视图 |
| FR-ORDER-01 | 从服务端今天起共 4 个自然日点餐 | 日期条只开放合法范围；越界或截止错误提供恢复路径 |
| FR-ORDER-02 | 每个日期 + 餐次最多一笔订单，提交即成立 | 至少选一道菜；重复提交受 loading、稳定幂等键和已有订单跳转保护 |
| FR-ORDER-03 | 管理员推进或纠正订单状态 | 只呈现角色当前可执行的操作；冲突后刷新，不在客户端推断最终结果 |
| FR-ORDER-04 | 历史订单使用下单快照 | 详情、时间线和评价始终渲染订单快照，不回查当前菜品覆盖历史内容 |
| FR-REVIEW-01 | 孕妇评价实际用餐 | 仅完成订单可评价；24 小时窗口外进入只读态；管理员可查看结果 |
| FR-NOTIFY-01 | 支持站内提醒 | 可查看、标记已读和全部已读；不请求浏览器通知权限 |
| FR-OPS-01 | 私有服务器交付 | 生产资源可由同源服务托管；认证数据不被 Service Worker 或浏览器持久缓存 |

### SDD-0.3 非功能需求基线

| ID | 约束 | 设计响应与可验证结果 |
| --- | --- | --- |
| NFR-UX-01 | 核心点餐流程清晰且可恢复 | 日期 -> 餐次 -> 选菜 -> 提交不超过 4 个主要步骤；空、错、加载和冲突状态均有下一步操作 |
| NFR-A11Y-01 | 满足 WCAG 2.2 AA 的适用要求 | 正常文本对比度不低于 4.5:1；键盘可完成流程；焦点可见且不被固定栏遮挡；状态不只靠颜色 |
| NFR-RESP-01 | 覆盖手机到桌面 | 320-430px 无横向滚动或遮挡；768px 增加留白；1024px 起管理员导航切换为左侧栏 |
| NFR-PERF-01 | 正常 4G 下首页 3 秒内可交互 | 路由级拆分、图片尺寸占位与懒加载、稳定骨架；长列表达到阈值后虚拟化 |
| NFR-STATE-01 | 刷新、返回和断网不破坏用户上下文 | 服务端状态由 Query 管理；未提交草稿与筛选按作用域恢复；失败写入不丢表单且不自动重放 |
| NFR-CONTRACT-01 | 前后端契约单一来源 | OpenAPI 生成 `src/api/generated.ts`；CI 检查生成差异；禁止手写同名请求/响应 DTO |
| NFR-SEC-01 | 浏览器端不扩大隐私暴露 | 不持久化会话凭证；用户文本只按纯文本渲染；生产 source map 不公开；日志与埋点脱敏 |
| NFR-COMPAT-01 | 支持目标手机浏览器 | iOS Safari、Android Chrome、微信内置浏览器的当前稳定版本完成关键 E2E；不依赖 hover 或 Web Push |

### SDD-0.4 架构决策记录

| ADR | 决策 | 原因 | 影响 |
| --- | --- | --- | --- |
| ADR-FE-001 | React 19 + TypeScript strict + Vite | H5 交互密集，需快速构建和明确类型边界 | 业务代码禁止隐式 `any`，按路由/功能拆分 |
| ADR-FE-002 | Ant Design 5 管交互组件，Tailwind CSS 4 管布局 | 复用成熟可访问组件，同时保持响应式布局可控 | 禁止覆盖 `.ant-*` 内部类和使用 `!important` 抢优先级 |
| ADR-FE-003 | React Router 7 Library Mode + 角色 Shell | 两类角色共享应用但拥有独立一级导航 | 守卫只改善体验，服务端仍是授权最终判定者 |
| ADR-FE-004 | TanStack Query 管服务端状态，Zustand 管短期 UI 状态 | 避免将远端数据复制进全局 Store | Query key 必须含家庭与筛选作用域，退出时清空两类状态 |
| ADR-FE-005 | OpenAPI 生成 API 类型 | 防止前后端 DTO 漂移 | 本文类型仅描述语义，生成文件才是可编译契约 |
| ADR-FE-006 | 日期和业务状态以服务端为准 | 客户端时钟、时区和缓存可能不可靠 | 客户端仅做预提示，不自行确认截止、权限或状态流转成功 |
| ADR-FE-007 | 手机底部导航，管理员宽屏左侧导航 | 匹配高频手机点餐与桌面管理场景 | 同一层级只保留一种主导航，路由与返回状态必须稳定 |
| ADR-FE-008 | PWA 只缓存版本化静态资源 | 核心数据私密且写操作不可离线重放 | 不缓存认证/API 响应，不实现离线下单和 Service Worker Push |

### SDD-0.5 前端不变量

以下规则优先级高于单页实现便利性：

1. `serverDate` 和服务端时区是日期条、截止提示及评价窗口的唯一业务时间基线。
2. 固定菜品池与日期无关；日期只进入草稿键和订单请求，不得进入菜品池缓存语义。
3. “待点餐”由 `order: null` 派生，不是可提交的订单状态；客户端不得构造 `PENDING` 订单。
4. API 请求/响应类型来自 OpenAPI；页面只能定义 ViewModel、表单模型和 UI 状态，不复制 DTO。
5. 写操作不自动重试；订单创建在一次用户提交意图内复用同一个幂等键，修改使用当前 `version`。
6. 切换成员或退出登录必须原子清空 Query 缓存、Zustand 状态和当前家庭的会话草稿，禁止跨家庭复用数据。
7. 历史订单只展示快照；当前菜品的名称、图片、类型或启停状态不得覆盖历史订单。
8. 权限、截止、状态流转和数据归属最终由服务端判定；前端隐藏按钮不能被当作安全控制。
9. 固定头部、操作栏和底部导航必须预留内容及安全区空间，不能遮挡滚动内容、键盘焦点或错误信息。
10. 每屏只突出一个主操作；所有状态具备文字说明，图标控件有可访问名称，关键操作可由键盘完成。

### SDD-0.6 设计追踪矩阵

| 需求 | 设计章节 | 实施计划 | 主要验证 |
| --- | --- | --- | --- |
| FR-AUTH-01/02、NFR-SEC-01 | 4、5、7、8.1、13 | Phase 0、2 | 启动路由、Cookie、401、退出清理、敏感数据扫描 |
| FR-DISH-01/02/03 | 7.4、8.3、9.2-9.4、10-11 | Phase 3、5 | 餐次/类型筛选、表单约束、版本冲突、缓存失效 |
| FR-ORDER-01/02/04 | 6-8、10-11 | Phase 3-4 | 日期边界、草稿、幂等、已有订单、快照与错误恢复 |
| FR-ORDER-03 | 8.5、9.1、9.5、10-11 | Phase 4、6 | 角色操作、状态冲突、需改菜、时间线 |
| FR-REVIEW-01 | 8.6、9.5 | Phase 4、6 | 完成态、24 小时窗口、只读与管理员查看 |
| FR-NOTIFY-01 | 5、7、9.1、9.6、11 | Phase 6 | 提醒列表、已读、深链、轮询与关闭开关 |
| FR-OPS-01、NFR-CONTRACT-01 | 3-4、6-7、15 | Phase 0、7 | OpenAPI 生成无差异、生产构建、静态托管与缓存策略 |
| NFR-UX/A11Y/RESP/PERF | 10、12-14 | Phase 1、3-7 | 组件、axe、键盘、视口、Web Vitals 与 Playwright 门禁 |

### SDD-0.7 文档与契约优先级

| 层级 | 权威内容 |
| --- | --- |
| PRD | 用户目标、范围、优先级和业务验收 |
| `backend/spec.md` + OpenAPI | API 路径、权限、错误码、状态机和传输 DTO |
| 本文 | 前端架构、页面行为、状态边界和质量门禁 |
| `H5-UI-UX-Design.md` + design system | 视觉 token、布局和详细交互；不得改变业务语义 |
| `frontend/plan.md` | 实施顺序、阶段产物和进入下一阶段的门禁 |
| 代码与测试 | 对上述基线的实现和可重复验证，不反向替代设计决策 |

发生冲突时先修正更高层文档，再同步下游文档、生成物、代码和测试；OpenAPI 与后端 SDD 不一致时停止联调并先修复契约。

### SDD-0.8 变更流程

任何影响路由、角色、API、状态模型、缓存键、日期语义、隐私边界、关键交互或可访问性验收的改动，必须按以下顺序完成：

1. 更新对应 `FR-*` / `NFR-*`、ADR 或前端不变量，明确兼容范围。
2. 更新页面/API/状态设计和追踪矩阵；接口变化先更新后端 SDD 与 OpenAPI。
3. 更新 `frontend/plan.md` 的阶段、测试场景和完成定义。
4. 重新生成 API 类型，执行受影响测试及完整质量门禁。
5. 在变更记录中说明迁移、缓存失效、灰度或回滚方式；不得只改页面代码绕过基线。

## 1. 目标与边界

前端提供一套响应式 Web 应用，根据当前会话角色展示孕妇端或管理员端。MVP 覆盖固定菜品池、今天及未来 3 天的自定义点菜、订单状态流转、站内提醒、实际用餐评价和菜品池管理。

MVP 不包含：过敏信息、套餐点菜、浏览器推送、多孕妇、多家庭切换、微信/手机号登录、离线下单和支付。

## 2. 技术选型

| 类别 | 选型 | 说明 |
| --- | --- | --- |
| 基础框架 | React 19 + TypeScript | 全部业务代码使用 TypeScript 严格模式 |
| 构建工具 | Vite | 开发服务器、生产构建、环境变量 |
| UI | Ant Design 5 | 表单、弹窗、日期、列表、反馈组件 |
| 样式 | Tailwind CSS 4 + `@tailwindcss/vite` | 页面布局、响应式、间距和轻量视觉样式 |
| 类名工具 | clsx + tailwind-merge | 条件类名和 Tailwind 类名冲突合并 |
| 图标 | lucide-react | 按钮和状态图标，不手写 SVG |
| 路由 | React Router 7（Library Mode） | 路由、嵌套路由、角色守卫 |
| 服务端状态 | TanStack Query 5 | 请求、缓存、失效、重试和轮询 |
| 表单 | Ant Design Form | 表单校验和提交状态 |
| 轻量客户端状态 | Zustand | 点菜草稿、页面筛选和导航恢复 |
| 日期 | dayjs | 固定使用 `Asia/Shanghai` 语义 |
| API 类型 | openapi-typescript | 从后端 OpenAPI 生成类型，禁止手写重复 DTO |
| 单元测试 | Vitest + Testing Library + MSW | 组件、Hook、接口场景测试 |
| 端到端测试 | Playwright | 手机和桌面关键流程 |
| 代码质量 | ESLint + Prettier + prettier-plugin-tailwindcss | CI 中强制执行并统一类名顺序 |

依赖版本在开发启动时写入 lockfile，CI 和 Docker 构建必须使用 lockfile 安装，不能使用浮动的 `latest`。

### 2.1 Ant Design 与 Tailwind CSS 职责边界

- Ant Design 负责表单、按钮、弹窗、抽屉、日期、分段控件、表格、分页和反馈等有交互语义的组件。
- Tailwind CSS 负责页面容器、Flex/Grid、间距、宽高、响应式、定位、文本排版和简单背景/边框。
- Ant Design 的颜色、圆角、字号和控件尺寸通过 `ConfigProvider` theme token 统一配置，不使用 Tailwind 复制一套组件主题。
- Tailwind 可以作用于 Ant Design 组件的外层容器和公开的 `className`，禁止选择或覆盖 `.ant-*` 内部实现类。
- 禁止使用 `!important` 与 Ant Design 抢样式优先级；确需修改组件外观时优先使用组件属性、Design Token 或官方 styles/classNames API。
- 条件类名统一通过 `cn()` 封装的 `clsx + tailwind-merge` 生成，禁止手写复杂字符串拼接。

## 3. 工程结构

```text
frontend/
├── public/
│   ├── icons/
│   └── manifest.webmanifest
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── router.tsx
│   │   ├── providers.tsx
│   │   └── theme.ts
│   ├── api/
│   │   ├── client.ts
│   │   ├── generated.ts
│   │   └── queryKeys.ts
│   ├── components/
│   │   ├── feedback/
│   │   ├── layout/
│   │   ├── dish-pool/
│   │   ├── order/
│   │   └── shared/
│   ├── features/
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── dishes/
│   │   ├── dish-pool/
│   │   ├── notifications/
│   │   ├── orders/
│   │   ├── preferences/
│   │   ├── reviews/
│   │   └── settings/
│   ├── hooks/
│   ├── stores/
│   ├── styles/
│   │   ├── tailwind.css
│   │   └── app.css
│   ├── types/
│   ├── utils/
│   │   └── cn.ts
│   └── main.tsx
├── tests/
├── .env.example
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

业务组件放在对应 `features` 中；只有跨业务复用的组件放入 `components/shared`。页面不能直接拼接 API URL，所有请求统一经过 `src/api/client.ts`。

Tailwind 使用 Vite 官方插件接入。全局样式入口为 `src/styles/tailwind.css`；`main.tsx` 只引入该入口和必要的应用样式。使用 CSS Layer 明确 `theme -> base -> antd -> components -> utilities` 顺序，Ant Design 通过 `StyleProvider layer` 注入 `antd` 层，确保 Tailwind utility 可预测且不破坏组件内部样式。

## 4. 运行配置

```dotenv
VITE_API_BASE_URL=/api/v1
VITE_APP_NAME=今天吃什么
VITE_TIMEZONE=Asia/Shanghai
```

- 生产环境前后端同源部署，默认 API 前缀为 `/api/v1`。
- 所有请求使用 `credentials: 'include'` 携带 HttpOnly 会话 Cookie。
- 前端不得保存邀请码、管理员初始化令牌或会话 token 到 `localStorage`。
- 可以在 `sessionStorage` 保存未提交点菜草稿，但退出登录时必须清除。

## 5. 角色、初始化与路由

### 5.1 会话初始化

应用启动依次调用：

1. `GET /system/status`：获取是否需要首次初始化、服务端日期和时区。
2. `GET /auth/me`：获取当前成员及角色；401 表示未登录。
3. 根据 `setupRequired`、登录状态和角色跳转到正确入口。

管理员首次部署通过 `/admin/setup` 输入部署时配置的 `SETUP_TOKEN`、家庭名称和管理员昵称。初始化成功后后端写入会话 Cookie；管理员会话丢失时通过 `/admin/access` 使用同一部署管理令牌恢复。孕妇始终通过 6 位邀请码 + 昵称加入，不显示角色选择。

### 5.2 路由表

| 路由 | 角色 | 页面 |
| --- | --- | --- |
| `/join` | 公开 | 邀请码 + 昵称加入页 |
| `/admin/setup` | 未初始化 | 管理员首次初始化页 |
| `/admin/access` | 未登录管理员 | 管理员会话恢复页 |
| `/` | `diner` | 今日三餐 |
| `/menu` | `diner` | 日期、餐次和固定菜品池 |
| `/menu/:date/:mealType` | `diner` | 固定菜品池与点菜 |
| `/orders` | `diner` | 进行中和历史订单 |
| `/orders/:orderId` | 当前家庭成员 | 订单详情 |
| `/orders/:orderId/review` | `diner` | 实际用餐评价 |
| `/me` | `diner` | 偏好、提醒和家庭信息 |
| `/admin` | `admin` | 管理员工作台 |
| `/admin/dishes` | `admin` | 固定菜品池 |
| `/admin/dishes/new` | `admin` | 新增菜品 |
| `/admin/dishes/:dishId/edit` | `admin` | 编辑菜品 |
| `/admin/orders` | `admin` | 订单检索与处理 |
| `/admin/orders/:orderId` | `admin` | 管理订单详情 |
| `/admin/settings` | `admin` | 家庭、餐次和邀请码设置 |
| `/notifications` | 已登录 | 站内提醒 |

`RoleGuard` 必须同时检查登录状态和角色。前端守卫只用于体验优化，权限最终由后端校验。

## 6. 共享领域类型

实际类型从 OpenAPI 生成，以下定义是前后台必须遵守的语义基线。

```ts
type Role = 'admin' | 'diner';
type MealType = 'breakfast' | 'lunch' | 'dinner';
type OrderStatus =
  | 'SUBMITTED'
  | 'SERVED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'CHANGE_REQUIRED';

type Satiety = 'INSUFFICIENT' | 'JUST_RIGHT' | 'TOO_FULL';

interface SessionMember {
  id: string;
  familyId: string;
  nickname: string;
  role: Role;
}

interface DishOption {
  id: string;
  name: string;
  type: 'ADD' | 'REMOVE';
}

interface DishType {
  id: string;
  name: string;
  displayOrder: number;
  status: 'ACTIVE' | 'INACTIVE';
  availableDishCount?: number; // 按 mealType 查询类型导航时返回
  version: number;
}

interface Dish {
  id: string;
  name: string;
  imageUrl: string | null;
  description: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  dishTypes: Pick<DishType, 'id' | 'name'>[];
  applicableMeals: MealType[]; // 必填，至少包含早餐、午餐、晚餐之一
  displayOrder: number;
  recommended: boolean;
  defaultServing: 1 | 2;
  servingNote: string;
  options: DishOption[];
  prepMinutes: number | null;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
}

interface DishPoolQuery {
  mealType?: MealType; // diner 必填；admin 省略时查询完整菜品池
  dishTypeId?: string; // diner 左侧类型导航选中的单个类型；省略表示“全部”
  keyword?: string;
  tasteTag?: string;
  nutritionTag?: string;
  maxPrepMinutes?: number;
  includeInactive?: boolean;
}

interface DishPoolResult {
  items: Dish[];
  total: number;
}

interface OrderItem {
  dishId: string | null;
  dishName: string;
  quantity: number;
  serving: 1 | 2;
  selectedOptions: DishOption[];
  snapshot: DishSnapshot;
}

interface DishSnapshot {
  name: string;
  imageUrl: string | null;
  description: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  quantity: number;
  serving: 1 | 2;
  selectedOptions: DishOption[];
}

interface MealReview {
  tasteScore: 1 | 2 | 3 | 4 | 5;
  satiety: Satiety;
  eatAgain: boolean;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

type NotificationType =
  | 'DISH_POOL_UPDATED'
  | 'ORDER_SUBMITTED'
  | 'ORDER_STATUS_CHANGED'
  | 'CHANGE_REQUIRED'
  | 'ORDER_CANCELLED'
  | 'ORDER_MODIFIED'
  | 'MISSING_ORDER'
  | 'SERVED_OVERDUE';

interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: 'DISH' | 'DISH_TYPE' | 'ORDER' | 'MEAL';
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

interface Order {
  id: string;
  date: string;
  mealType: MealType;
  status: OrderStatus;
  note: string;
  expectedAt: string | null;
  items: OrderItem[];
  version: number;
  submittedAt: string;
  completedAt: string | null;
  review: MealReview | null;
}
```

“待点餐”不是 `OrderStatus`。当某个日期和餐次没有订单时，前端将 `order: null` 显示为“待点餐”；禁止向后端提交 `PENDING` 或创建空订单。

## 7. API 消费规范

### 7.1 响应格式

成功：

```json
{
  "data": {},
  "meta": { "requestId": "01..." }
}
```

失败：

```json
{
  "error": {
    "code": "ORDER_VERSION_CONFLICT",
    "message": "订单已被更新，请刷新后重试",
    "requestId": "01...",
    "details": {}
  }
}
```

### 7.2 请求约定

- 创建订单必须发送 `Idempotency-Key`，值为客户端生成的 UUID。
- 更新订单和菜品必须提交当前 `version`。
- 日期参数使用 `YYYY-MM-DD`；时间戳使用带时区的 ISO 8601。
- 列表接口的筛选值放 query string，写操作使用 JSON；图片使用 `multipart/form-data`。
- 前端只做即时提示，日期范围、截止时间、状态流转和权限由后端最终判定。

### 7.3 全局错误处理

| HTTP/错误码 | 前端行为 |
| --- | --- |
| 400 `VALIDATION_ERROR` | 保留表单值，将字段错误就近展示；无法映射到字段时显示页内错误摘要 |
| 401 `UNAUTHENTICATED` | 清空缓存和草稿；管理员路由跳转 `/admin/access`，其他路由跳转 `/join` |
| 403 `FORBIDDEN` | 展示无权限结果页，不自动重试 |
| 403 `ORIGIN_NOT_ALLOWED` | 停止写入并展示部署地址错误，不提示用户重复提交 |
| 404 `NOT_FOUND` | 展示资源不存在页 |
| 409 `ORDER_VERSION_CONFLICT` | 弹窗说明数据已变化，刷新详情 |
| 409 `ORDER_ALREADY_EXISTS` | 跳转已有订单详情 |
| 409 `RESOURCE_VERSION_CONFLICT` | 弹窗说明菜品池已被更新，重新加载菜品池后再编辑 |
| 409 `DISH_TYPE_NAME_EXISTS` | 保留类型名称输入，提示当前家庭已存在同名类型 |
| 409 `IDEMPOTENCY_KEY_REUSED` | 提示本次提交标识已被占用，重新确认当前订单后再提交 |
| 422 `DATE_OUT_OF_RANGE` | 回到服务端日期允许范围，并保留对应合法餐次的草稿 |
| 422 `CUTOFF_PASSED` | 提示联系管理员代为补点 |
| 422 `DISH_NOT_AVAILABLE` | 提示菜品已停用或不适用当前餐次，刷新固定菜品池并保留其他已选内容 |
| 422 `DISH_TYPE_NOT_AVAILABLE` | 当前类型已停用或无可选菜品，切换到“全部”并刷新列表 |
| 422 `INVALID_STATUS_TRANSITION` | 刷新订单并展示后端文案 |
| 422 `REVIEW_NOT_ALLOWED` | 刷新订单与评价；窗口已关闭时切换为只读态 |
| 429 `RATE_LIMITED` | 展示稍后再试及剩余等待时间 |
| 5xx | 保留表单/草稿，展示重试操作和 requestId |

TanStack Query 对 GET 最多重试 2 次；写操作不自动重试。网络恢复后只刷新查询，不自动重复提交订单。

### 7.4 菜品池请求

孕妇进入某个日期和餐次时调用：

```text
GET /dishes?mealType=lunch&dishTypeId=&keyword=&tasteTag=&nutritionTag=&maxPrepMinutes=
```

该接口返回当前家庭菜品池中启用且适用午餐的菜品。`dishTypeId` 是左侧导航当前选中类型，未传表示“全部”；传入时只返回关联该类型的菜品。请求不携带日期，因为固定菜品池与日期无关；日期只保存在点菜草稿和订单请求中。`maxPrepMinutes` 用于筛选预计制作时长不超过指定分钟数的菜品。管理员端可额外传 `includeInactive=true` 查看停用菜品，也可省略 `mealType` 查询完整菜品池。

点菜页在餐次变更时同时调用：

```text
GET /dish-types?mealType=lunch
GET /dishes?mealType=lunch&dishTypeId=
```

`/dish-types` 仅返回当前家庭启用、且在该餐次至少关联一道启用菜品的类型，按 `displayOrder`、名称排序。前端在列表首位本地补充“全部”，不为“全部”请求类型 ID。

## 8. 孕妇端页面规格

### 8.1 加入家庭页

- 字段：6 位邀请码、昵称（1-20 字）。
- 邀请码自动转大写并去除空格；昵称保留中文但去除首尾空格。
- 提交调用 `POST /auth/join`，成功后进入 `/`。
- 不展示管理员角色选项、不保存邀请码。
- 连续失败时遵循 429 返回的等待时间禁用按钮。

### 8.2 今日页

- 顶部展示家庭名称、昵称、服务端日期。
- 固定展示早餐、午餐、晚餐三个餐次区块，尺寸稳定，不因状态变化跳动。
- 每个餐次展示截止时间、菜品摘要和状态；无订单显示“待点餐”。
- 状态为 `COMPLETED` 且无评价时显示“去评价”。
- 页面激活时刷新；前台停留期间每 60 秒刷新一次，不做浏览器推送。

### 8.3 固定菜品池与点菜页

- 日期条包含今天、明天、后天和第 3 天，共 4 个自然日；日期基于服务端返回的 `serverDate`。
- 选择日期只确定订单的用餐日期，不改变菜品池内容。
- 使用早餐/午餐/晚餐分段控件切换餐次。
- 菜品的餐次类别为必填多选配置；切换到早餐、午餐或晚餐时，只查询关联当前餐次类别的启用菜品。
- 餐次下方使用点单应用式双栏布局：左侧为 84px 宽的可滚动菜品类型导航，首项固定为“全部”；右侧为独立滚动的菜品列表。
- 左侧类型导航请求当前餐次下有可选菜品的启用类型。点击类型后以 `dishTypeId` 重新查询右侧列表；点击“全部”移除该参数。菜品可关联多种类型，因此可出现在多个类型结果中。
- 切换餐次时清空已选类型并回到“全部”；页面返回时恢复日期、餐次、类型和右侧列表滚动位置。
- 右侧菜品列表按推荐、管理员排序和最近添加排序。关键词、口味、营养、制作时长作为补充筛选，置于右侧顶部或移动端筛选抽屉。
- 菜品列表支持多选；每项可设置份量、数量和加料/去料选项。
- 孕妇端不返回停用菜品；当前餐次没有适用菜品时展示明确空状态。当前类型无菜品时显示“该类型暂无可选菜品”和“查看全部”按钮。
- 已有 `SUBMITTED` 订单时载入订单内容进入编辑态。
- 底部固定操作栏展示已选菜品数和“确认点菜/保存修改”。
- 点菜草稿按 `familyId + date + mealType` 存入 `sessionStorage`；成功提交、退出登录或订单不可编辑时清除。

### 8.4 点菜确认

- 展示日期、餐次、期望用餐时间、菜品、份量、选项和备注。
- 备注最多 100 字，支持常用备注快捷填充。
- 首次提交调用 `POST /orders`；编辑调用 `PATCH /orders/:id`。
- 提交期间按钮进入 loading 并禁止重复点击；请求带幂等键。
- 成功后失效今日、菜品池、订单列表和提醒缓存，跳转订单详情。

### 8.5 订单详情

- 展示菜品快照，不使用当前菜品池内容覆盖历史信息。
- 使用时间线展示状态日志、操作人和时间。
- `SUBMITTED` 且未截止时允许孕妇编辑或取消。
- `CHANGE_REQUIRED` 显示管理员原因和“重新点菜”。
- `COMPLETED` 显示评价或“去评价”。

### 8.6 实际用餐评价

- 仅 `COMPLETED` 订单可进入。
- 字段：1-5 星、饱腹感单选、是否愿意再吃、自定义反馈（0-100 字）。
- 评价提交调用 `PUT /orders/:id/review`。
- 提交后 24 小时内可编辑；超过时间展示只读评价。

### 8.7 我的

- 编辑口味偏好、少盐/少油/少糖、不接受的烹饪方式和常用备注。
- 管理站内提醒开关。
- 展示家庭名称、本人昵称和退出登录按钮。
- 不出现过敏、健康风险、手机号或第三方账号字段。

## 9. 管理员端页面规格

### 9.1 工作台

- 展示今日三个餐次、已下单待准备、需改菜、已出餐待完成数量。
- 待办优先级：超时未点餐 > 需改菜 > 已下单 > 已出餐。
- 快捷操作进入订单详情，不在卡片上放置容易误触的完成按钮。
- 页面激活时刷新；前台停留每 30 秒刷新一次。

### 9.2 菜品池

- 列表支持启用状态、餐次类别、菜品类型、关键词、口味标签、营养标签和制作时长筛选。
- 新建/编辑字段与 `Dish` 类型一致，包含餐次类别、菜品类型、展示顺序和推荐状态。
- 图片上传前校验 JPEG/PNG/WebP、最大 5MB；上传成功后使用后端 URL 预览。
- 图片必须上传私有服务器，前端不得提交外部图片 URL。
- 停用和恢复启用使用二次确认；MVP 不提供物理删除，有历史引用的菜品只能停用。
- 菜品保存成功后立即刷新固定菜品池，并显示“已更新，孕妇端下次打开即可看到”；不提供发布或按日期复制操作，临时无法准备通过停用和“需改菜”流程处理。
- 管理员可在停用菜品的操作菜单中选择“恢复启用”；启用后按适用餐次立即返回孕妇端菜品池。

### 9.3 菜品池编辑

- 菜品池不按日期编辑，管理员新增或编辑后立即对孕妇端生效。
- 餐次类别使用必填 `Checkbox.Group`，提供早餐、午餐、晚餐三项，至少选择一项；编辑时回填既有多选值。
- 菜品类型使用必填、可搜索的 Ant Design `Select mode="multiple"`。搜索无结果时显示“新建「关键词」”，确认后调用 `POST /dish-types` 并自动选中新类型；已有类型按名称复用。
- 支持调整菜品池排序、推荐状态、餐次类别和菜品类型。
- 新建菜品不提交 `version`，由服务端初始化版本；编辑、启用、停用和批量编辑提交当前 `version`；409 时要求刷新，不能静默覆盖。
- 停用菜品后不再出现在孕妇端的新订单中，已提交订单仍使用菜品快照。
- 新增、编辑、复制、启用或停用菜品后，孕妇端通过站内提醒看到菜品池更新；提醒关闭只影响提醒，不影响菜品池实际更新。

### 9.4 菜品类型管理

- 在菜品池页工具栏提供“管理类型”入口，使用 `Drawer` 展示当前家庭类型。
- 支持新增、重命名、排序、停用和恢复类型；新建与重命名按家庭内名称去重，名称 1-20 字。
- 已关联菜品的类型不提供物理删除；停用前弹窗展示关联菜品数并说明停用后不再出现在孕妇端左侧导航。停用后，编辑菜品仍显示该类型但须先恢复启用或改选其他类型。
- 类型变更成功后失效 `dish-types` 和 `dishes` 缓存；若当前选中类型被停用或不再有可选菜品，自动切换至“全部”并提示。

### 9.5 订单处理

- 筛选：日期范围、餐次、状态、菜名/备注关键词。
- `SUBMITTED -> SERVED -> COMPLETED` 为主操作路径。
- P1 批量状态操作调用后端批量接口，提交订单 ID、目标状态和统一原因；接口先校验全部订单，任一订单不满足条件则整体不变更，并返回逐笔失败原因。
- `SUBMITTED -> CHANGE_REQUIRED` 必须填写原因。
- 状态回退、管理员代点、截止后修改和取消必须填写原因。
- 每次操作均使用确认弹窗，弹窗明确旧状态、新状态和影响订单。

### 9.6 设置

- 家庭名称和管理员昵称。
- 早餐、午餐、晚餐截止时间，默认 07:30/10:30/16:30。
- 站内提醒开关和提醒时间，不出现浏览器通知权限入口。
- 当前邀请码只显示掩码；重新生成前说明旧邀请码立即失效，新邀请码仅在生成成功后展示一次。
- 提供退出登录；数据备份/恢复由服务器运维完成，MVP 页面只展示部署信息。

## 10. 公共组件

| 组件 | 责任 |
| --- | --- |
| `AppShell` | 顶栏、底部导航、安全区域和桌面宽度约束 |
| `DateStrip` | 服务端日期起算的 4 日选择器 |
| `MealSegmented` | 早餐/午餐/晚餐切换 |
| `DishTypeNav` | 左侧固定宽度类型导航，含“全部”、选中态和独立滚动 |
| `DishPoolList` | 右侧固定菜品池列表、补充筛选和空状态 |
| `DishListItem` | 菜品信息、选择态、不可用态和数量入口 |
| `DishTypeManager` | 管理员类型库抽屉：新增、重命名、排序、停用和恢复 |
| `OrderStatusTag` | 状态文字、颜色和图标统一映射 |
| `OrderTimeline` | 状态日志时间线 |
| `StickyActionBar` | 底部固定主操作区 |
| `EmptyState` | 菜品池为空、无适用菜品、无订单、无评价等空状态 |
| `ErrorState` | 可恢复错误、requestId 和重试按钮 |
| `ConfirmActionModal` | 取消、状态修改、停用等确认操作 |
| `ImageUploader` | 上传、进度、格式/大小校验和预览 |

页面不得嵌套多层卡片。工具按钮优先使用图标并提供 Tooltip；提交、取消等明确命令使用图标 + 文字。

## 11. 状态与缓存策略

- Query key 必须由 `familyId` 隔离，例如 `['dishes', familyId, mealType, filters]`。
- 今日页数据 `staleTime` 15 秒；菜品池和菜品类型 60 秒；设置 5 分钟。
- 写操作成功后按领域精确失效，禁止全量刷新整个应用。
- 切换账号时调用 `queryClient.clear()` 并清空 Zustand 和 `sessionStorage`。
- 页面筛选和滚动位置按路由保存，返回页面时恢复。
- 客户端不计算最终状态流转；按钮是否显示由当前状态和角色决定，提交仍由后端校验。

## 12. 视觉与响应式

- 主要设计宽度 375px，必须验证 320px、375px、430px 和 1280px。
- 孕妇端内容最大宽度 640px；管理员桌面列表最大宽度 1280px。
- 手机端底部导航固定，内容预留 `env(safe-area-inset-bottom)`。
- 所有触控目标至少 44px；移动端正文默认 16px，辅助信息不小于 14px，表单输入保持 16px。
- 状态不能只用颜色表达，必须同时使用文字和图标。
- Ant Design 主题使用克制的暖红作为主操作色、绿色表示完成、琥珀色表示需处理；页面背景保持中性，不使用大面积渐变。
- 响应式布局优先使用 Tailwind 断点和容器类；业务组件内不得新增重复的媒体查询。
- Tailwind 任意值只用于安全区域、稳定尺寸等无法由现有尺度表达的场景，禁止大量使用无规则的任意颜色和像素值。
- 文字不得截断关键菜名和状态；超长菜名最多两行，列表高度保持稳定。

## 13. 可访问性与安全

- 表单控件有可见 label，错误信息与字段关联。
- 弹窗打开后聚焦首个可操作元素，关闭后恢复焦点。
- 全部关键流程可仅使用键盘完成，Tab 顺序与视觉顺序一致，`:focus-visible` 清晰可见。
- 固定头部、底部导航、确认栏和虚拟键盘不得遮挡当前焦点、字段错误或提交结果。
- 图片必须有菜名 alt；装饰图片使用空 alt。
- 尊重 `prefers-reduced-motion`；关闭非必要动效，状态正确性不依赖动画结束事件。
- 不使用 `dangerouslySetInnerHTML` 渲染用户输入。
- 用户备注和评价按纯文本显示。
- 生产构建不输出 source map 到公开目录，除非私有错误监控明确需要。
- 不在日志和埋点中记录邀请码、备注全文或评价全文。

## 14. 测试要求

### 14.1 单元与组件测试

- 日期范围始终是服务端今天起 4 个自然日。
- 无订单正确显示“待点餐”。
- 各订单状态的按钮权限和文案正确。
- 点菜至少选择一个菜品，备注不超过 100 字。
- 409 版本冲突、422 截止、401 失效会话处理正确。
- 评价 24 小时编辑窗口正确。
- 图片上传格式、大小和失败重试正确。
- 菜品停用或不适用当前餐次时，孕妇端不能选择该菜，已提交订单仍展示快照。
- 餐次类别为空时菜品表单不能提交；多选早餐/午餐/晚餐能正确传递。
- 左侧类型导航只展示当前餐次下有启用菜品的类型；切换餐次后自动回到“全部”。
- 新建、重命名、停用菜品类型后，类型导航和菜品列表缓存正确失效；历史订单中的类型快照不变。
- 会话失效或退出后 Query、Zustand 与 `sessionStorage` 同时清空，下一名成员看不到前一会话数据。
- 写操作失败不自动重放；同一次订单提交意图复用幂等键，用户重新编辑后生成新键。
- 固定栏、弹窗和抽屉的焦点管理、Escape 关闭和 reduced-motion 行为正确。

### 14.2 E2E 测试

1. 管理员首次初始化并创建菜品、上传图片，菜品立即进入菜品池。
2. 孕妇使用邀请码 + 昵称加入并提交订单，状态立即为已下单。
3. 管理员将订单改为已出餐、已完成。
4. 孕妇提交并修改实际用餐评价，管理员可查看。
5. 管理员发起需改菜，孕妇重新选择。
6. 管理员新建“蔬菜”“牛肉”类型，在菜品编辑中多选类型和餐次类别；孕妇在午餐页通过左侧类型导航筛选到对应菜品。
7. 截止后孕妇被阻止，管理员可以代为补点。
8. 两个页面并发编辑时，旧版本提交收到冲突提示。
9. 管理员新增、编辑、启用或停用菜品后，固定菜品池立即更新，孕妇端能看到站内提醒。
10. 会话过期后按当前路由进入正确登录页，重新登录不会恢复上一成员的缓存或草稿。

Playwright 至少覆盖 iPhone 13（390x844）和桌面（1280x800），并检查无横向滚动、底部操作不遮挡内容。

## 15. 构建与交付

- `npm run dev`：本地开发。
- `npm run typecheck`：TypeScript 检查。
- `npm run lint`：代码规范。
- `npm run test`：单元测试。
- `npm run test:e2e`：端到端测试。
- `npm run build`：输出 `dist/`。

生产构建由后端静态托管或 Nginx 托管，并将 `/api`、`/uploads` 转发给 Node.js。PWA 仅缓存版本化静态资源，不缓存认证接口、菜品池、订单和评价响应，也不提供离线写入。

## 16. 前端完成标准

- PRD 中所有 MVP 页面可从手机浏览器完成闭环。
- 不出现过敏信息、套餐、浏览器通知或多孕妇入口。
- 所有日期范围以服务端日期为准，只开放今天及未来 3 天。
- 孕妇提交后立即看到“已下单”，管理员能推进至已完成。
- 实际评价可提交、24 小时内修改并由管理员查看。
- 图片只通过私有服务器上传接口保存和展示。
- 页面布局和响应式使用 Tailwind CSS，交互组件使用 Ant Design，代码中不存在直接覆盖 `.ant-*` 的样式。
- OpenAPI 生成类型无未提交差异，代码中不存在重复请求/响应 DTO。
- TypeScript strict、lint、单元/组件测试、生产构建和关键流程 E2E 全部通过。
- 320px 至 430px 无内容溢出或遮挡；键盘、焦点、对比度和 reduced-motion 验收通过。

## 17. UI/UX 结构图

### 17.1 孕妇端信息架构

```mermaid
flowchart TD
  Join[加入家庭<br/>邀请码 + 昵称] --> Today[今日]
  Today --> Meal[选择日期 + 餐次]
  Meal --> Pool[固定菜品池]
  Pool --> Detail[菜品详情 / 选择份量与选项]
  Detail --> Confirm[确认点菜]
  Confirm --> Submitted[已下单]
  Submitted --> Served[已出餐]
  Served --> Completed[已完成]
  Completed --> Review[实际用餐评价]
  Today --> Orders[订单]
  Orders --> OrderDetail[订单详情 / 状态时间线]
  Today --> Notifications[站内提醒]
  Today --> Me[我的]
  Me --> Preferences[口味偏好 / 常用备注]
```

### 17.2 关键点菜 UX 流程

```mermaid
flowchart LR
  Date[今天至未来 3 天<br/>共 4 个自然日] --> MealType[早餐 / 午餐 / 晚餐]
  MealType --> TypeNav[左侧类型导航<br/>全部 / 蔬菜 / 牛肉 / 猪肉…]
  TypeNav --> Query[读取当前餐次和类型下的启用菜品]
  Query --> Select[多选菜品<br/>数量 / 份量 / 选项]
  Select --> Note[备注与期望用餐时间]
  Note --> Check{至少选择 1 道菜?}
  Check -- 否 --> Error[提示并停留在当前页]
  Check -- 是 --> Cutoff{是否超过截止时间?}
  Cutoff -- 否 --> Submit[提交订单]
  Cutoff -- 是 --> Contact[提示联系管理员代为补点]
  Submit --> Status[立即显示“已下单”]
```

### 17.3 管理员菜品池维护流程

```mermaid
flowchart LR
  PoolAdmin[菜品池] --> TypeLibrary[菜品类型库<br/>新增 / 重命名 / 排序 / 停用]
  TypeLibrary --> Save[新增 / 编辑菜品时多选类型与餐次类别]
  PoolAdmin --> Save
  Save --> Immediate[保存成功即生效]
  Immediate --> Cache[失效菜品池缓存]
  Immediate --> Notice{提醒开关开启?}
  Notice -- 是 --> NoticeOn[向孕妇创建站内提醒]
  Notice -- 否 --> NoticeOff[不创建提醒记录]
  Immediate --> Snapshot[不改动已提交订单快照]
```

### 17.4 孕妇端点菜页布局

```mermaid
flowchart TB
  subgraph Mobile[手机端 375px 点菜页]
    Header[家庭名称 / 当前日期]
    DateStrip[日期条：今天 / 明天 / 后天 / 第 3 天]
    MealTabs[餐次分段：早餐 | 午餐 | 晚餐]
    TypeNav[左侧类型导航：全部 / 蔬菜 / 牛肉 / 猪肉…]
    Filter[右侧补充筛选：关键词 / 口味 / 营养标签]
    DishList[右侧固定菜品池列表]
    DishCard[菜品卡片：图片 / 名称 / 食材 / 标签 / 选择数量]
    ActionBar[底部固定操作栏：已选数量 + 确认点菜]
    BottomNav[底部导航：今日 / 点菜 / 订单 / 我的]
    Header --> DateStrip --> MealTabs --> TypeNav
    TypeNav --> Filter --> DishList --> DishCard
    DishCard --> ActionBar
    ActionBar --> BottomNav
  end
```

### 17.5 管理员工作台布局

```mermaid
flowchart TB
  subgraph AdminDesktop[管理员工作台]
    AdminHeader[家庭名称 / 站内提醒 / 管理员菜单]
    Summary[今日摘要：待处理 / 需改菜 / 已出餐待完成]
    Todo[按紧急程度排列的待办订单]
    TodoDetail[订单详情：菜品快照 / 备注 / 状态时间线]
    QuickAction[主操作：已出餐 / 已完成 / 需改菜]
    AdminNav[侧边导航：工作台 / 菜品池 / 订单 / 设置]
    AdminHeader --> Summary --> Todo --> TodoDetail --> QuickAction
    AdminNav --> Todo
  end
```
