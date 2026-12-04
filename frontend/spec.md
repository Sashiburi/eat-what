# 今天吃什么 - 前端 SDD / 技术规格

- 文档版本：v3.1（2026-10-08，对齐 PRD v1.7 与后端 API 1.1.0；**锁定时机改为订单日当天 24 点后**，订单日当天仍可修改/取消，相关文案与验收同步）
- 技术范围：React + TypeScript + Ant Design + Tailwind CSS 手机网页
- 上游文档：[PRD-今天吃什么.md](../PRD-今天吃什么.md)
- 后端契约：[backend/spec.md](../backend/spec.md)；在线 OpenAPI：`GET /api/openapi.json`
- 交互基线：[H5-UI-UX-Design.md](H5-UI-UX-Design.md)
- 实施计划：[plan.md](plan.md)
- 部署形态：单机 Docker Compose，公网 IP + HTTP 直访（见 [docs/deployment.md](../docs/deployment.md)）
- 状态：SDD 设计基线，可进入实施

> **v3.0 相对 v2.0 的主要变更**：角色由 `diner`（孕妇）改为 `member`（家庭成员）并引入 `canEditMenu` 菜单编辑权限；订单模型改为 `PENDING/PLACED` + 独立 `locked` 布尔 + `mealResult`（`EATEN/UNEATEN`）；移除份量（`serving`）与截止时间（`cutoffAt`）语义，改为「订单日当天 24 点自动锁定」；新增家庭图片库（`/dish-images`）、成员管理、评价汇总、批量用餐结果与偏好/提醒设置；图片上传上限由 5MB 修正为 **2MB**；明确当前 IP+HTTP 部署下**无 Service Worker / PWA 能力**，前端按纯在线设计。

> 本文按 Software Design Document（SDD）流程组织：先冻结产品需求、非功能约束和前后端责任边界，再确定前端架构、状态模型和交互不变量，随后由实施计划和自动化门禁验证。页面代码、契约类型、设计稿和测试不得绕过本文单独改变业务语义。

## SDD-0. 设计基线

### SDD-0.1 目标、范围与核心闭环

前端提供一套响应式 Web 应用，根据服务端会话角色与菜单编辑权限展示「家庭成员端」或「管理员端」。MVP 覆盖固定菜品池、今天及未来 3 天的自定义点菜、订单日当天 24 点自动锁定、用餐结果标记（已用餐/未用餐）、实际用餐评价、家庭图片库和菜品池管理。

核心闭环：

```text
管理员/菜单编辑成员维护固定菜品池与家庭图片库 -> 家庭成员按服务端日期/餐次/类型选菜
        -> 确认并提交订单（PLACED，locked=false）
        -> 订单日当天 24 点自动锁定（locked=true）
        -> 管理员标记用餐结果（EATEN / UNEATEN）
        -> 家庭成员对 EATEN 订单提交实际用餐评价
```

MVP 不包含：过敏或医疗信息、套餐点菜、浏览器推送、多家庭切换、微信或手机号登录、离线下单与支付采购。P1（批量用餐结果、菜品批量编辑、评价汇总增强）不得成为 MVP 主流程的前置依赖。

### SDD-0.2 功能需求基线

前端沿用 PRD 与后端 SDD 的 `FR-*` 标识，不创建含义重复的页面级需求编号。

| ID | 用户可见需求 | 前端验收结果 |
| --- | --- | --- |
| FR-AUTH-01 | 管理员初始化/恢复访问；家庭成员使用邀请码 + 昵称加入 | 启动状态可判定；成功后按角色与权限进入正确 Shell；失败保留可修正输入 |
| FR-AUTH-02 | 使用 HttpOnly 会话 Cookie 访问 API | 所有请求携带 Cookie；前端存储、日志和埋点中不存在 token 或邀请码 |
| FR-MEMBER-01 | 管理员授予/收回家庭成员的菜单编辑权限 | 权限开关即时生效；被收回成员的菜品管理入口立即隐藏，写操作由服务端 403 兜底 |
| FR-DISH-01 | 管理员/菜单编辑成员维护长期固定菜品池 | 新增、编辑、复制、启停后缓存精确失效，家庭成员下次查询立即看到结果 |
| FR-DISH-02 | 菜品至少适用一个餐次（早餐/午餐/晚餐，可多选） | 表单阻止空选择；家庭成员端只展示当前餐次可选菜品 |
| FR-DISH-03 | 菜品关联家庭自定义类型（可多选、可新建） | 点菜页左侧类型导航按当前餐次筛选；「全部」为本地视图，不为它请求类型 ID |
| FR-IMAGE-01 | 家庭图片库：上传、从库选择、引用计数与受保护删除 | 上传成功即入库；菜品编辑可切换图片；引用 > 0 的图片不可删除并给出引用提示 |
| FR-ORDER-01 | 从服务端今天起共 4 个自然日点菜 | 日期条只开放合法范围；`DATE_OUT_OF_RANGE` 提供恢复路径 |
| FR-ORDER-02 | 每个日期 + 餐次全家庭最多一笔订单，提交即 `PLACED` | 至少选一道菜；重复提交受 loading、幂等键和已有订单跳转保护 |
| FR-LOCK-01 | 订单日当天 24 点自动锁定所有写操作 | 锁定后编辑/取消入口禁用并提示「已锁定」；`ORDER_LOCKED` 刷新详情不重试 |
| FR-MEALRESULT-01 | 管理员标记已用餐/未用餐（P1 支持批量） | 标记为独立字段不改变订单状态；重复标记由 `MEAL_RESULT_ALREADY_SET` 拦截 |
| FR-REVIEW-01 | 家庭成员对已用餐订单提交实际用餐评价 | 仅 `mealResult=EATEN` 且本人点餐可评价；24 小时窗口外只读；管理员可查看汇总 |
| FR-NOTIFY-01 | 支持站内提醒 | 可查看、单条已读和全部已读；不请求浏览器通知权限 |
| FR-OPS-01 | 私有服务器交付 | 生产资源由同源服务托管，`/api`、`/uploads` 同源转发；不使用 Service Worker |

### SDD-0.3 非功能需求基线

| ID | 约束 | 设计响应与可验证结果 |
| --- | --- | --- |
| NFR-UX-01 | 核心点餐流程清晰且可恢复 | 日期 -> 餐次 -> 选菜 -> 提交不超过 4 个主要步骤；空、错、加载、锁定和冲突状态均有下一步操作 |
| NFR-A11Y-01 | 满足 WCAG 2.2 AA 的适用要求 | 正常文本对比度不低于 4.5:1；键盘可完成流程；焦点可见且不被固定栏遮挡；状态不只靠颜色 |
| NFR-RESP-01 | 覆盖手机到桌面 | 320-430px 无横向滚动或遮挡；768px 增加留白；1024px 起管理端导航切换为左侧栏 |
| NFR-PERF-01 | 正常 4G 下首页 3 秒内可交互 | 路由级拆分、图片尺寸占位与懒加载、稳定骨架；长列表达到阈值后虚拟化 |
| NFR-STATE-01 | 刷新、返回和断网不破坏用户上下文 | 服务端状态由 Query 管理；未提交草稿与筛选按作用域恢复；失败写入不丢表单且不自动重放 |
| NFR-CONTRACT-01 | 前后端契约单一来源 | 以 `backend/spec.md` 与在线 OpenAPI 为契约；类型集中在 `src/api/types.ts` 手工维护并与契约审查同步，后端补齐 schema 组件后切换为 `openapi-typescript` 生成 |
| NFR-SEC-01 | 浏览器端不扩大隐私暴露 | 不持久化会话凭证；用户文本只按纯文本渲染；生产 source map 不公开；日志与埋点脱敏 |
| NFR-COMPAT-01 | 支持目标手机浏览器 | iOS Safari、Android Chrome、微信内置浏览器的当前稳定版本完成关键 E2E；不依赖 hover 或 Web Push |

### SDD-0.4 架构决策记录

| ADR | 决策 | 原因 | 影响 |
| --- | --- | --- | --- |
| ADR-FE-001 | React 19 + TypeScript strict + Vite | H5 交互密集，需快速构建和明确类型边界 | 业务代码禁止隐式 `any`，按路由/功能拆分 |
| ADR-FE-002 | Ant Design 5 管交互组件，Tailwind CSS 4 管布局 | 复用成熟可访问组件，同时保持响应式布局可控 | 禁止覆盖 `.ant-*` 内部类和使用 `!important` 抢优先级 |
| ADR-FE-003 | React Router 7 Library Mode + 角色/权限 Shell | 家庭成员与管理员共享应用但拥有独立一级导航；菜单编辑权限为叠加能力 | 守卫只改善体验，服务端仍是授权最终判定者 |
| ADR-FE-004 | TanStack Query 管服务端状态，Zustand 管短期 UI 状态 | 避免将远端数据复制进全局 Store | Query key 必须含家庭与筛选作用域，退出时清空两类状态 |
| ADR-FE-005 | 契约类型集中手写维护（过渡期） | 当前 OpenAPI 只有路径级描述、无 schema 组件，无法直接生成 | 类型文件与 `backend/spec.md` 同步评审；后端补 schema 后切换生成方案 |
| ADR-FE-006 | 日期、锁定和业务状态以服务端为准 | 客户端时钟、时区和缓存可能不可靠 | 客户端仅做预提示，`serverDate`/`isLocked`/`orderDate` 一律使用服务端字段 |
| ADR-FE-007 | 手机底部导航，管理端宽屏左侧导航 | 匹配高频手机点餐与桌面管理场景 | 同一层级只保留一种主导航，路由与返回状态必须稳定 |
| ADR-FE-008 | 不使用 Service Worker / PWA 离线能力 | 当前部署为 IP + HTTP（非安全上下文，SW 不可用），且核心数据私密、写操作不可离线重放 | 静态资源用 HTTP 缓存头控制；迁 HTTPS 后再评估 SW 需求 |

### SDD-0.5 前端不变量

以下规则优先级高于单页实现便利性：

1. `serverDate`（来源 `GET /system/status`）和服务端时区是日期条、锁定判断及评价窗口的唯一业务时间基线。
2. 固定菜品池与日期无关；日期只进入草稿键和订单请求，不得进入菜品池缓存语义。
3. 「待点餐」由 `order: null` 派生（`PENDING` 不落库）；客户端不得构造 `PENDING` 订单，也不得创建空订单。
4. `locked` 与 `mealResult` 是订单上**独立于 `status` 的字段**；前端不得把锁定或用餐结果渲染为订单状态机中的状态。
5. 接口类型以 `backend/spec.md` 为语义基线、集中在 `src/api/types.ts`；页面只能定义 ViewModel、表单模型和 UI 状态，不复制 DTO 定义。
6. 写操作不自动重试；订单创建在一次用户提交意图内复用同一个 `Idempotency-Key`，修改/取消使用当前 `version`（乐观锁）。
7. 切换成员或退出登录必须原子清空 Query 缓存、Zustand 状态和当前家庭的会话草稿，禁止跨家庭复用数据。
8. 历史订单只展示快照；当前菜品的名称、图片、类型或启停状态不得覆盖历史订单内容。
9. 权限（`role`、`canEditMenu`）、锁定、状态流转和数据归属最终由服务端判定；前端隐藏按钮不能被当作安全控制。
10. 固定头部、操作栏和底部导航必须预留内容及安全区空间，不能遮挡滚动内容、键盘焦点或错误信息。
11. 每屏只突出一个主操作；所有状态具备文字说明，图标控件有可访问名称，关键操作可由键盘完成。

### SDD-0.6 设计追踪矩阵

| 需求 | 设计章节 | 实施计划 | 主要验证 |
| --- | --- | --- | --- |
| FR-AUTH-01/02、NFR-SEC-01 | 5、7、8.1、13 | Phase 0、2 | 启动路由、Cookie、401、退出清理、敏感数据扫描 |
| FR-MEMBER-01 | 5.2、9.7、11 | Phase 6 | 权限开关、入口显隐、403 兜底、缓存失效 |
| FR-DISH-01/02/03 | 7.4、8.3、9.3-9.4、10-11 | Phase 3、5 | 餐次/类型筛选、表单约束、版本冲突、缓存失效 |
| FR-IMAGE-01 | 7.5、9.3、9.5、10-11 | Phase 5 | 上传校验、图片库选择、引用计数与删除冲突 |
| FR-ORDER-01/02、FR-LOCK-01 | 6-8、10-11 | Phase 3-4 | 日期边界、草稿、幂等、已有订单、锁定禁用与错误恢复 |
| FR-MEALRESULT-01、FR-REVIEW-01 | 8.5-8.6、9.2、9.9 | Phase 4、6 | 用餐结果标记、评价窗口、只读与汇总 |
| FR-NOTIFY-01 | 5.2、7.6、9.x、11 | Phase 6 | 提醒列表、已读、深链、轮询与关闭开关 |
| FR-OPS-01、NFR-CONTRACT-01 | 3-4、6-7、15 | Phase 0、7 | 类型与契约审查、生产构建、静态托管与缓存策略 |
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

发生冲突时先修正更高层文档，再同步下游文档、契约类型、代码和测试；OpenAPI 与后端 SDD 不一致时停止联调并先修复契约。

### SDD-0.8 变更流程

任何影响路由、角色、API、状态模型、缓存键、日期语义、隐私边界、关键交互或可访问性验收的改动，必须按以下顺序完成：

1. 更新对应 `FR-*` / `NFR-*`、ADR 或前端不变量，明确兼容范围。
2. 更新页面/API/状态设计和追踪矩阵；接口变化先更新后端 SDD 与 OpenAPI。
3. 更新 `frontend/plan.md` 的阶段、测试场景和完成定义。
4. 同步 `src/api/types.ts` 并执行受影响测试及完整质量门禁。
5. 在变更记录中说明迁移、缓存失效、灰度或回滚方式；不得只改页面代码绕过基线。

## 1. 目标与边界

前端提供一套响应式 Web 应用，根据当前会话角色（`admin` / `member`）与菜单编辑权限（`canEditMenu`）展示家庭成员端或管理员端。MVP 覆盖固定菜品池、今天及未来 3 天的自定义点菜、订单日当天 24 点自动锁定、用餐结果标记、实际用餐评价、家庭图片库和菜品池管理。

MVP 不包含：过敏与健康信息、套餐点菜、浏览器推送、多家庭切换、微信/手机号登录、离线下单和支付。

## 2. 技术选型

| 类别 | 选型 | 说明 |
| --- | --- | --- |
| 基础框架 | React 19 + TypeScript | 全部业务代码使用 TypeScript 严格模式 |
| 构建工具 | Vite | 开发服务器、生产构建、环境变量 |
| UI | Ant Design 5 | 表单、弹窗、日期、列表、上传、反馈组件 |
| 样式 | Tailwind CSS 4 + `@tailwindcss/vite` | 页面布局、响应式、间距和轻量视觉样式 |
| 类名工具 | clsx + tailwind-merge | 条件类名和 Tailwind 类名冲突合并 |
| 图标 | lucide-react | 按钮和状态图标，不手写 SVG |
| 路由 | React Router 7（Library Mode） | 路由、嵌套路由、角色与权限守卫 |
| 服务端状态 | TanStack Query 5 | 请求、缓存、失效、重试和轮询 |
| 表单 | Ant Design Form | 表单校验和提交状态 |
| 轻量客户端状态 | Zustand | 点菜草稿、页面筛选和导航恢复 |
| 日期 | dayjs | 固定使用 `Asia/Shanghai` 语义 |
| API 类型 | `src/api/types.ts`（过渡期手写） | 与 `backend/spec.md` 同步评审；后端补 schema 后切换 `openapi-typescript` |
| 单元测试 | Vitest + Testing Library + MSW | 组件、Hook、接口场景测试 |
| 端到端测试 | Playwright | 手机和桌面关键流程 |
| 代码质量 | ESLint + Prettier + prettier-plugin-tailwindcss | CI 中强制执行并统一类名顺序 |

依赖版本在开发启动时写入 lockfile，CI 和 Docker 构建必须使用 lockfile 安装，不能使用浮动的 `latest`。

### 2.1 Ant Design 与 Tailwind CSS 职责边界

- Ant Design 负责表单、按钮、弹窗、抽屉、日期、分段控件、上传、表格、分页和反馈等有交互语义的组件。
- Tailwind CSS 负责页面容器、Flex/Grid、间距、宽高、响应式、定位、文本排版和简单背景/边框。
- Ant Design 的颜色、圆角、字号和控件尺寸通过 `ConfigProvider` theme token 统一配置，不使用 Tailwind 复制一套组件主题。
- Tailwind 可以作用于 Ant Design 组件的外层容器和公开的 `className`，禁止选择或覆盖 `.ant-*` 内部实现类。
- 禁止使用 `!important` 与 Ant Design 抢样式优先级；确需修改组件外观时优先使用组件属性、Design Token 或官方 styles/classNames API。
- 条件类名统一通过 `cn()` 封装的 `clsx + tailwind-merge` 生成，禁止手写复杂字符串拼接。

## 3. 工程结构

```text
frontend/
├── public/
│   └── icons/
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── router.tsx
│   │   ├── providers.tsx
│   │   └── theme.ts
│   ├── api/
│   │   ├── client.ts
│   │   ├── types.ts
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
│   │   ├── dish-images/
│   │   ├── dishes/
│   │   ├── dish-types/
│   │   ├── members/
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

- 生产环境前后端**同源**部署（当前为 Caddy 统一入口）：前端静态资源、`/api/v1`、`/uploads` 由同一地址提供。
- 所有请求使用 `credentials: 'include'` 携带 HttpOnly 会话 Cookie。
- 前端不得保存邀请码、Setup Token 或会话 token 到 `localStorage`。
- 可以在 `sessionStorage` 保存未提交点菜草稿，但退出登录时必须清除。

### 4.1 Origin 约束（重要）

后端对写请求（POST/PATCH/PUT/DELETE）校验 `Origin` 必须与 `PUBLIC_BASE_URL` 一致（`ORIGIN_NOT_ALLOWED` 之外一律拒绝）：

- 生产：同源部署天然满足；**禁止**把前端部署到与 API 不同的端口/域名后跨源调用。
- 本地开发：Vite dev server（默认 `http://localhost:5173`）代理 `/api` 到后端 `http://localhost:3000` 时，浏览器发出的 `Origin` 是 `http://localhost:5173`，因此本地后端 `.env` 需设置 `PUBLIC_BASE_URL=http://localhost:5173`，或在 Vite 代理层改写 `Origin` 请求头（二选一，写进 README 与 `.env.example` 注释）。

## 5. 角色、初始化与路由

### 5.1 会话初始化

应用启动依次调用：

1. `GET /system/status`：获取 `setupRequired`、服务端日期 `serverDate`、时区与 `apiVersion`。
2. `GET /auth/me`：获取当前成员、家庭与权限（`role`、`canEditMenu`）；401 表示未登录。
3. 根据 `setupRequired`、登录状态和角色跳转到正确入口。

管理员首次部署通过 `/admin/setup` 输入部署时配置的 `SETUP_TOKEN`、家庭名称和管理员昵称。初始化成功后后端写入会话 Cookie；管理员会话丢失时通过 `/admin/access` 使用同一部署令牌（`X-Setup-Token` 头）恢复。家庭成员始终通过 6 位邀请码 + 昵称加入，不显示角色选择。

### 5.2 路由表

| 路由 | 访问条件 | 页面 |
| --- | --- | --- |
| `/join` | 公开 | 邀请码 + 昵称加入页 |
| `/admin/setup` | 未初始化 | 管理员首次初始化页 |
| `/admin/access` | 未登录管理员 | 管理员会话恢复页 |
| `/` | 已登录 | 今日三餐（家庭成员为主；管理员可查看个人视图） |
| `/menu` | 已登录 | 点菜首页（默认今天/午餐） |
| `/menu/:date/:mealType` | 已登录 | 日期 + 餐次 + 固定菜品池点菜页 |
| `/orders` | 已登录 | 订单列表：待点餐、已点餐与历史 |
| `/orders/:orderId` | 本人或 `admin` | 订单详情（家庭成员视角） |
| `/orders/:orderId/review` | 点餐人本人 | 实际用餐评价 |
| `/me` | 已登录 | 偏好、提醒和家庭信息 |
| `/notifications` | 已登录 | 站内提醒 |
| `/admin` | `admin` | 管理员工作台 |
| `/admin/orders` | `admin` | 订单检索与用餐结果处理 |
| `/admin/orders/:orderId` | `admin` | 管理订单详情（标记已用餐/未用餐、代点/代改/代取消） |
| `/admin/reviews` | `admin` | 评价汇总 |
| `/admin/members` | `admin` | 成员管理（菜单编辑权限） |
| `/admin/settings` | `admin` | 家庭、餐次提醒、邀请码与通知设置 |
| `/manage/dishes` | `admin` 或 `canEditMenu` | 固定菜品池（列表与启停） |
| `/manage/dishes/new` | `admin` 或 `canEditMenu` | 新增菜品 |
| `/manage/dishes/:dishId/edit` | `admin` 或 `canEditMenu` | 编辑菜品 |
| `/manage/dish-types` | `admin` 或 `canEditMenu` | 菜品类型管理 |
| `/manage/dish-images` | `admin` 或 `canEditMenu` | 家庭图片库 |

`RequireAuth`、`RequireAdmin`、`RequireMenuEdit`（`admin || canEditMenu`）三种守卫只用于体验优化，权限最终由后端 403 校验。管理员端导航中的「菜品池」直达 `/manage/dishes`。

## 6. 共享领域类型

类型集中在 `src/api/types.ts`，与 `backend/spec.md` 同步评审（见 ADR-FE-005）。以下为语义基线（字段名与后端一致）：

```ts
type Role = 'admin' | 'member';
type MealType = 'breakfast' | 'lunch' | 'dinner';
type OrderStatus = 'PENDING' | 'PLACED';     // PENDING 仅展示态，不落库
type MealResult = 'EATEN' | 'UNEATEN';
type Satiety = 'INSUFFICIENT' | 'JUST_RIGHT' | 'TOO_FULL';
type ResourceStatus = 'ACTIVE' | 'INACTIVE';

interface SystemStatus {
  setupRequired: boolean;
  serverDate: string;      // YYYY-MM-DD
  serverTime: string;      // ISO 8601 带时区
  timezone: string;        // Asia/Shanghai
  apiVersion: string;
}

interface SessionMember {
  id: string;
  familyId: string;
  nickname: string;
  role: Role;
  canEditMenu: boolean;    // 仅 role=member 有效；admin 恒为 true
}

interface MemberSummary {
  id: string;
  nickname: string;
  role: Role;
  canEditMenu: boolean;
  active: boolean;
  version: number;
}

interface FamilyInfo {
  id: string;
  name: string;
  timezone: string;
  inviteCodeMasked: string | null;             // 仅返回掩码
  mealSettings: Record<MealType, { reminderTimes: string[]; version: number }>;
  notificationSettings: { dishPoolUpdates: boolean; orderUpdates: boolean; reminders: boolean };
  version: number;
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
  status: ResourceStatus;
  availableDishCount?: number; // 按 mealType 查询类型导航时返回
  version: number;
}

interface DishImage {
  id: string;
  url: string;                 // 私有服务器地址，如 /uploads/dish-images/...
  width: number;
  height: number;
  size: number;                // 字节
  originalName: string;
  uploadedBy: string;
  uploadedAt: string;
  referenceCount: number;      // 被菜品引用次数；0 才可删除
}

interface Dish {
  id: string;
  name: string;
  imageId: string | null;
  imageUrl: string | null;     // 服务端展开后的展示地址；空为统一占位图
  description: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  dishTypeIds: string[];
  dishTypes?: Pick<DishType, 'id' | 'name'>[];
  applicableMeals: MealType[]; // 必填，1-3 项
  options: DishOption[];
  prepMinutes: number | null;
  displayOrder: number;
  recommended: boolean;
  adminNote: string;           // 仅管理端可见
  status: ResourceStatus;
  version: number;
}

interface DishPoolQuery {
  mealType: MealType;          // 家庭成员必填；admin/canEditMenu 可省略查全量
  dishTypeId?: string;         // 左侧类型导航选中的单个类型；省略表示「全部」
  keyword?: string;
  tasteTag?: string;
  nutritionTag?: string;
  maxPrepMinutes?: number;
  includeInactive?: boolean;   // 仅 admin/canEditMenu
}

interface OrderItem {
  dishId: string | null;
  dishName: string;
  quantity: number;            // 1-5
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
  selectedOptions: DishOption[];
  // 注意：不含份量字段（份量由实际备餐决定）
}

interface MealReview {
  tasteScore: 1 | 2 | 3 | 4 | 5;
  satiety: Satiety;
  eatAgain: boolean;
  comment: string;             // ≤ 100 字
  createdAt: string;
  updatedAt: string;
}

interface Order {
  id: string;
  memberId: string;            // 点餐人（提交人）
  memberNickname: string;
  orderDate: string;           // 订单日（用餐日期）YYYY-MM-DD
  mealType: MealType;
  status: OrderStatus;         // 全家庭同日期+餐次唯一一笔
  locked: boolean;             // 订单日当天 24 点后由服务端置 true
  mealResult: MealResult | null;
  mealResultNote: string | null;
  note: string;                // ≤ 100 字
  items: OrderItem[];
  version: number;
  submittedAt: string;
  lastModifiedAt: string;
  lastModifiedBy: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  review: MealReview | null;
}

type NotificationType =
  | 'DISH_POOL_UPDATED'
  | 'ORDER_SUBMITTED'
  | 'ORDER_MODIFIED'
  | 'ORDER_CANCELLED'
  | 'ORDER_LOCKED'
  | 'MEAL_RESULT_MARKED'
  | 'MISSING_ORDER'
  | 'DISH_IMAGE_UPDATED';

interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: 'DISH' | 'DISH_TYPE' | 'DISH_IMAGE' | 'ORDER' | 'MEAL';
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

interface DashboardMeal {
  mealType: MealType;
  orderDate: string;           // 该餐次对应的订单日
  isLocked: boolean;           // 订单日当天 24 点后 true
  availableDishCount: number;
  order: Order | null;         // null 呈现为「待点餐」
}

interface Dashboard {
  date: string;
  meals: DashboardMeal[];
  todo?: {                     // 仅 admin / canEditMenu 返回
    lockedWithoutOrder: number;
    unlockedWithoutOrder: number;
    awaitingMealResult: number;
    pendingList: Order[];
  };
}
```

「待点餐」不是可提交的订单状态：当某个日期和餐次没有订单时，前端将 `order: null` 显示为「待点餐」；禁止向后端提交空订单。`locked`、`mealResult` 与 `status` 三者独立，界面不得混用为同一条状态链。

## 7. API 消费规范

所有路径以 `/api/v1` 为前缀（`VITE_API_BASE_URL`）。

### 7.1 响应格式

成功：

```json
{
  "data": {},
  "meta": { "requestId": "01...", "page": 1, "pageSize": 20, "total": 42 }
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

- 创建订单必须发送 `Idempotency-Key`（客户端生成的 UUID，单次提交意图内复用）。
- 更新订单、取消订单、菜品、菜品类型、成员权限和家庭设置必须提交当前 `version`。
- 日期参数使用 `YYYY-MM-DD`；时间戳使用带时区的 ISO 8601；提醒时间使用 `HH:mm`。
- 列表接口筛选值放 query string，写操作使用 JSON；图片上传使用 `multipart/form-data`。
- 前端只做即时提示，日期范围、锁定、评价窗口、状态流转和权限由后端最终判定。

### 7.3 全局错误处理

| HTTP/错误码 | 前端行为 |
| --- | --- |
| 400 `VALIDATION_ERROR` | 保留表单值，将字段错误就近展示；无法映射到字段时显示页内错误摘要 |
| 401 `UNAUTHENTICATED` | 清空缓存和草稿；管理员路由跳转 `/admin/access`，其他路由跳转 `/join` |
| 403 `FORBIDDEN` | 展示无权限结果页，不自动重试；权限被收回时刷新会话并隐藏管理入口 |
| 403 `ORIGIN_NOT_ALLOWED` | 停止写入并展示部署地址配置错误，不提示用户重复提交 |
| 404 `NOT_FOUND` | 展示资源不存在页 |
| 409 `SYSTEM_ALREADY_INITIALIZED` | `/admin/setup` 切换为恢复访问入口 |
| 409 `ORDER_ALREADY_EXISTS` | 跳转已有订单详情（编辑态） |
| 409 `ORDER_VERSION_CONFLICT` | 弹窗说明订单已变化，刷新详情后重试 |
| 409 `RESOURCE_VERSION_CONFLICT` | 弹窗说明资源已被更新（菜品/家庭设置/成员权限），重新加载后再编辑 |
| 409 `DISH_TYPE_NAME_EXISTS` | 保留类型名称输入，提示当前家庭已存在同名类型 |
| 409 `IDEMPOTENCY_KEY_REUSED` | 提示本次提交标识已被占用，请刷新订单后重新确认 |
| 409 `DISH_IMAGE_IN_USE` | 阻止删除并提示引用该图片的菜品数，先解除引用再删除 |
| 422 `DATE_OUT_OF_RANGE` | 回到服务端日期允许范围（今天至 +3 天），保留对应合法餐次的草稿 |
| 422 `ORDER_LOCKED` | 提示「订单已锁定」，刷新详情；禁用编辑/取消入口，不重试 |
| 422 `MEAL_RESULT_ALREADY_SET` | 刷新订单，展示已有用餐结果，禁用重复标记 |
| 422 `DISH_NOT_AVAILABLE` | 提示菜品已停用或不适用当前餐次，刷新固定菜品池并保留其他已选内容 |
| 422 `DISH_TYPE_NOT_AVAILABLE` | 当前类型已停用或无可用菜品，切换至「全部」并刷新列表 |
| 422 `REVIEW_NOT_ALLOWED` | 刷新订单与评价；未用餐或窗口已关闭时切换为只读态 |
| 429 `RATE_LIMITED` | 展示稍后再试及剩余等待时间（加入/恢复访问页按返回值禁用按钮） |
| 5xx | 保留表单/草稿，展示重试操作和 requestId |

TanStack Query 对 GET 最多重试 2 次；写操作不自动重试。网络恢复后只刷新查询，不自动重复提交订单。

### 7.4 菜品池与类型请求

进入某个日期和餐次时调用：

```text
GET /dishes?mealType=lunch&dishTypeId=&keyword=&tasteTag=&nutritionTag=&maxPrepMinutes=
GET /dish-types?mealType=lunch
```

- `/dishes` 返回当前家庭 `ACTIVE` 且 `applicableMeals` 含当前餐次的菜品；`dishTypeId` 为左侧导航当前选中类型（单个），省略表示「全部」；请求不携带日期（固定菜品池与日期无关）。
- 排序固定 `recommended DESC, displayOrder ASC, createdAt DESC`，前端不再二次排序。
- `/dish-types` 仅返回当前家庭启用、且在该餐次至少关联一道启用菜品的类型（含 `availableDishCount`），按 `displayOrder`、名称排序；「全部」为前端本地补充项，不为它请求类型 ID。
- admin/canEditMenu 可省略 `mealType` 查完整菜品池、传 `includeInactive=true` 查看停用菜品与类型；家庭成员端强制 `includeInactive=false`。

### 7.5 图片上传与图片库

- 上传：`POST /dish-images`，`multipart/form-data`；允许 jpg/png/webp，**单张 ≤ 2MB**；服务端校验并转码，返回 `{ dishImageId, url, width, height, size, referenceCount }`。
- 上传前前端做类型与大小预校验；校验失败不发请求。
- 图片库：`GET /dish-images` 分页（含引用次数）；`DELETE /dish-images/:dishImageId` 仅当 `referenceCount=0`。
- 菜品表单中 `imageId` 可选：省略使用统一占位图；选择图片库图片或先上传再选择，二者都只传 `imageId`；禁止写入外部图片 URL。
- 历史订单展示快照中的图片地址，不受图片库删除影响。

### 7.6 站内提醒请求

```text
GET  /notifications?unreadOnly=false
POST /notifications/:id/read
POST /notifications/read-all
```

提醒仅站内展示；不请求浏览器通知权限，不实现 Web Push / Service Worker Push。

## 8. 家庭成员端页面规格

### 8.1 加入家庭页

- 字段：6 位邀请码、昵称（1-20 字）。
- 邀请码自动转大写并去除空格；昵称保留中文但去除首尾空格。
- 提交调用 `POST /auth/join`，成功后进入 `/`。
- 不展示管理员角色选项、不保存邀请码。
- 连续失败时遵循 429 返回的等待时间禁用按钮。

### 8.2 今日页

- 顶部展示家庭名称、昵称、服务端日期（`serverDate`）。
- 固定展示早餐、午餐、晚餐三个餐次区块，尺寸稳定，不因状态变化跳动：
  - 餐次名称与计划时间（如「早餐 08:00 前」，时间来自家庭餐次设置）。
  - 状态：`order ? 已点餐 : 待点餐`；已点餐展示菜品名称与缩略图（最多 3 个 + 计数）。
  - 未点餐且 `!isLocked`：显示「去点菜」。
  - 未点餐且 `isLocked`：显示「已锁定」，提示无法再补点。
  - 已点餐且 `!isLocked`：显示「修改订单」入口。
  - 已点餐且 `isLocked`：显示「已锁定」标签；`mealResult` 已标记时展示已用餐/未用餐。
- 页面激活时刷新；前台停留期间每 60 秒刷新一次，不做浏览器推送。

### 8.3 固定菜品池与点菜页

- 日期条包含今天、明天、后天和第 3 天，共 4 个自然日；日期基于 `serverDate`；支持日历选择同范围日期；今天突出显示。
- 选择日期只确定订单的用餐日期，不改变菜品池内容。
- 使用早餐/午餐/晚餐分段控件切换餐次；切换时清空已选类型并回到「全部」。
- 餐次下方使用点单应用式双栏布局：左侧 84px 宽可滚动类型导航（首项固定「全部」），右侧独立滚动菜品列表。
- 左侧类型导航请求当前餐次下有可选菜品的启用类型；点击类型后以 `dishTypeId` 重新查询右侧列表；点击「全部」移除该参数。菜品可关联多种类型，可出现在多个类型结果中。
- 右侧列表按服务端排序；关键词、口味、营养标签、制作时长作为补充筛选，置于右侧顶部或移动端筛选抽屉，不替代类型导航。
- 菜品卡片展示：图片（可无图占位）、名称、描述、食材、类型（可多个）、口味/营养标签、加料/去料选项；**不展示份量选项**；支持多选与数量（1-5）。
- 当前餐次没有适用菜品时显示空状态；当前类型无菜品时显示「该类型暂无可选菜品」和「查看全部」按钮。
- 已有未锁定订单（`PLACED && !locked`）时载入订单内容进入编辑态；已锁定订单进入只读提示，不提供修改入口。
- 底部固定操作栏展示已选菜品数和「确认点菜/保存修改」。
- 点菜草稿按 `familyId + orderDate + mealType` 存入 `sessionStorage`；成功提交、退出登录或订单不可编辑时清除。
- 页面返回时恢复日期、餐次、类型与右侧列表滚动位置。

### 8.4 点菜确认

- 展示日期、餐次、期望用餐时间、菜品与数量、选项和备注。
- 备注最多 100 字，支持常用备注快捷填充（少油、少盐、不要辣、不放香菜、食材切小、分开装、现做）。
- 明确展示「订单日当天 24 点后自动锁定，锁定后不可修改或取消」提示。
- 首次提交调用 `POST /orders`；编辑调用 `PATCH /orders/:id`（带 `version`）。
- 提交期间按钮进入 loading 并禁止重复点击；请求带 `Idempotency-Key`。
- 成功后失效今日（dashboard）、订单列表和提醒缓存，跳转订单详情。

### 8.5 订单详情

- 展示菜品快照，不使用当前菜品池内容覆盖历史信息。
- 使用时间线展示状态变更（提交、修改、取消、锁定）、操作人和时间。
- `PLACED && !locked`：允许本人编辑或取消（取消需填写原因，提供快捷原因：临时不想吃、外出、身体不适、改吃其他）。
- `locked=true`：展示「已锁定」标识，编辑与取消入口禁用并附说明；仅展示内容。
- 展示用餐结果（`mealResult` 已标记时）：已用餐/未用餐 + 结果备注。
- `mealResult=EATEN` 且本人点餐：展示「去评价」或已有评价。

### 8.6 实际用餐评价

- 仅订单点餐人本人、且 `mealResult=EATEN` 时可进入提交。
- 字段：1-5 星（好吃程度）、饱腹感单选（不足/刚好/偏饱）、是否愿意再次吃、自定义反馈（0-100 字）。
- 评价提交调用 `PUT /orders/:id/review`；服务端按幂等创建/更新。
- 首次提交后 24 小时内可修改；超过窗口展示只读评价。
- 评价仅本人与管理员可见；不改变订单状态。

### 8.7 我的

- 偏好设置（`PATCH /preferences`）：口味标签多选（可自定义，如清淡/酸/甜/辣/少盐/少油/少糖，≤20 项）与常用备注（≤20 条，每条 ≤30 字）。
- 提醒设置（`PATCH /settings/notifications`）：菜品池更新、订单变化、免打扰提醒三个开关。
- 展示家庭名称、本人昵称、是否有菜单编辑权限；有权限时提供「菜品池管理」入口（跳转 `/manage/dishes`）。
- 退出登录调用 `POST /auth/logout`，成功后清空全部缓存与草稿并跳转 `/join`。
- 不出现过敏、健康风险、手机号或第三方账号字段（后端 strict 校验会拒绝未知字段）。

### 8.8 菜单编辑权限成员

具备 `canEditMenu` 的家庭成员复用管理员端的菜品池管理能力（`/manage/*`），但不显示工作台、订单处理、成员管理与家庭设置入口；接口权限以服务端为准。

## 9. 管理员端页面规格

### 9.1 工作台

- 数据来源 `GET /dashboard?date=YYYY-MM-DD`。
- 今日汇总：三个餐次的订单状态、已点餐数量、「已锁定未点餐」数量、「订单日未到未点餐」数量、待标记用餐结果数量。
- 待办列表按紧急程度分组展示：① 订单日已到且已锁定但未点餐（不可补点）→ ② 订单日未到且未点餐（可提醒/代点）→ ③ 已点餐待用餐（订单日已到）→ ④ 已过订单日但未标记用餐结果。
- 每条待办显示日期、餐次、点餐人昵称、菜品摘要、备注、是否已锁定和最后更新时间。
- 快捷按钮：查看今日已点餐订单、查看今日全部订单、进入菜品池管理；不在卡片上放置易误触的标记按钮。
- 页面激活时刷新；前台停留每 30 秒刷新一次。

### 9.2 订单处理

- 筛选：日期范围、餐次、状态（待点餐需结合日期推断）、关键词（菜名/备注）。
- 主操作：标记用餐结果（`POST /orders/:orderId/meal-result`，`{ result: 'EATEN' | 'UNEATEN', note? }`），必须二次确认，弹窗说明订单与影响；
- 用餐结果一经标记不可撤销、不可重复（`MEAL_RESULT_ALREADY_SET`），UI 在标记后禁用入口。
- P1 批量：`PATCH /orders/batch/meal-result`（`{ orderIds, result, note? }`），提交前确认影响的订单数量，完成后显示逐笔成功/失败明细。
- 代点：订单日未到时可在点菜页以管理员身份提交，创建订单请求带 `adminOverride: { reason: 1-200 字 }`。
- 代改/代取消：订单日未时提交 `PATCH` / `cancel` 并附 `adminOverride.reason`；订单日次日 0 点起服务端返回 `ORDER_LOCKED`，UI 不展示入口。
- 所有写操作使用确认弹窗，明确订单、目标结果与时间提示；操作成功后精确失效订单、工作台和提醒缓存。

### 9.3 菜品池

- 列表支持启用状态、餐次类别、菜品类型、关键词、口味、营养标签和制作时长筛选（`includeInactive=true` 可见停用菜品）。
- 操作：新增、编辑、复制（`POST /dishes/:dishId/duplicate`）、启用、停用、调整排序与推荐状态。
- 停用和恢复启用使用二次确认；MVP 不提供物理删除，有历史引用的菜品只能停用。
- 菜品保存成功后立即失效菜品池缓存，并提示「已更新，家庭成员下次打开即可看到」；不提供发布或按日期复制操作。
- 图片入口：卡片与表单均从 `imageId` 渲染；未设置图片时显示统一占位图与「去添加图片」提示。
- 管理类型与图片库在页面工具栏提供入口（`/manage/dish-types`、`/manage/dish-images`）。

### 9.4 菜品编辑

- 字段与 `Dish` 契约一致：名称（1-50 字，必填）、简介（≤200 字）、主要食材（必填，标签输入）、食材明细、口味标签、营养标签、**餐次类别（必填多选，至少一项）**、**菜品类型（必填多选，至少一项，支持搜索与直接新建）**、加料/去料选项、预计制作时长（1-600 分钟，可空）、展示顺序、是否推荐、管理员备注（≤200 字，仅管理端可见）。
- 不提供份量字段。
- 图片：支持「上传新图片」（调 `POST /dish-images`，jpg/png/webp ≤2MB）或「从图片库选择」（`GET /dish-images` 分页缩略图，显示引用次数）；也可暂不设置使用占位图。
- 菜品类型搜索无结果时显示「新建『关键词』」，确认后调用 `POST /dish-types`（名称 ≤20 字，家庭内唯一）并自动选中新类型。
- 新建不提交 `version`；编辑/启停提交当前 `version`；409 `RESOURCE_VERSION_CONFLICT` 时要求刷新，不能静默覆盖。

### 9.5 家庭图片库

- 分页展示家庭图片：缩略图、`originalName`、上传成员、上传时间、`referenceCount`。
- 支持按上传时间、引用次数排序；点击图片可查看大图与引用信息。
- 删除（`DELETE /dish-images/:dishImageId`）：仅允许 `referenceCount=0` 的图片；引用 > 0 时按钮禁用并提示 `DISH_IMAGE_IN_USE`（列出引用菜品入口）。
- 图片库按家庭隔离，删除不影响历史订单快照中的图片展示。

### 9.6 菜品类型管理

- 展示当前家庭类型：名称、排序、状态、关联菜品数（`availableDishCount`）。
- 支持新增、重命名、排序、停用和恢复；新建与重命名按家庭内名称去重（`DISH_TYPE_NAME_EXISTS`），名称 1-20 字。
- 已关联菜品的类型不提供物理删除；停用前弹窗展示关联菜品数并说明停用后不再出现在家庭成员端左侧导航。
- 类型变更成功后失效 `dish-types` 与 `dishes` 缓存；若当前选中类型被停用或不再有可选菜品，自动切换至「全部」并提示。

### 9.7 成员管理

- 数据来源 `GET /family/members`；展示昵称、角色、`canEditMenu`、加入时间。
- 为 `member` 开启/关闭菜单编辑权限：`PATCH /family/members/:memberId/menu-edit`（`{ canEditMenu, version }`），操作需二次确认并说明权限范围（可维护菜品池与图片库）。
- 不允许修改 `admin` 成员；管理员自身不显示开关。
- 权限变更成功后失效成员列表与当前会话（若被改的是自己）；被收回者的管理入口在下一次刷新后隐藏，写操作由服务端 403 兜底。

### 9.8 设置

- 家庭名称（`PATCH /family`，带 `version`，1-30 字）。
- 餐次提醒时间（`PUT /settings/meals/:mealType`，`{ reminderTimes: string[] (HH:mm, ≤5 项), version }`）：默认早餐前一天 20:00 与当天 07:00、午餐 09:30、晚餐 15:30；**仅影响站内提醒，不构成订单截止时间**。
- 通知设置（`PATCH /settings/notifications`）：菜品池更新、订单变化、提醒开关。
- 邀请码：默认只展示掩码；`POST /family/invite/rotate` 重新生成，弹窗说明旧邀请码立即失效，新邀请码仅在成功响应中展示一次并可复制。
- 提供退出登录；数据备份/恢复由服务器运维完成（见 `docs/deployment.md`），MVP 页面只展示部署信息。

### 9.9 评价汇总

- 数据来源 `GET /admin/reviews/summary`。
- 按菜品聚合展示评价次数、平均好吃程度、愿意再吃比例与最近评论摘录，用于调整菜品池。
- 评价详情从订单详情进入，管理员只读。

## 10. 公共组件

| 组件 | 责任 |
| --- | --- |
| `AppShell` | 顶栏、底部导航/侧边导航、安全区域和桌面宽度约束 |
| `DateStrip` | 服务端日期起算的 4 日选择器 |
| `MealSegmented` | 早餐/午餐/晚餐切换 |
| `DishTypeNav` | 左侧固定宽度类型导航，含「全部」、选中态和独立滚动 |
| `DishPoolList` | 右侧固定菜品池列表、补充筛选和空状态 |
| `DishListItem` | 菜品信息、选择态、不可用态和数量入口 |
| `DishImagePicker` | 图片上传 + 图片库选择组合面板（含引用计数提示） |
| `DishTypeManager` | 类型库抽屉：新增、重命名、排序、停用和恢复 |
| `MemberPermissionSwitch` | 成员菜单编辑权限开关（含影响说明） |
| `MealResultModal` | 用餐结果标记确认（已用餐/未用餐 + 备注） |
| `OrderStatusTag` | 订单状态 + 锁定 + 用餐结果的组合展示（文字、颜色、图标三重表达） |
| `OrderTimeline` | 状态日志时间线（提交、修改、取消、锁定） |
| `StickyActionBar` | 底部固定主操作区 |
| `EmptyState` | 菜品池为空、无适用菜品、无订单、无评价等空状态 |
| `ErrorState` | 可恢复错误、requestId 和重试按钮 |
| `ConfirmActionModal` | 取消、用餐结果、停用、权限变更等确认操作 |
| `LockedBadge` | 「已锁定」统一标识与提示文案 |

页面不得嵌套多层卡片。工具按钮优先使用图标并提供 Tooltip；提交、取消等明确命令使用图标 + 文字。

## 11. 状态与缓存策略

- Query key 必须由 `familyId` 隔离，例如：

```ts
['system-status']
['me']
['family']
['members', familyId]
['dashboard', familyId, date]                      // date 为订单日
['dishes', familyId, { mealType, dishTypeId, keyword, tasteTag, nutritionTag, maxPrepMinutes, includeInactive }]
['dish', familyId, dishId]
['dish-types', familyId, { mealType, includeInactive }]
['dish-images', familyId, { page, sort }]
['orders', familyId, { scope, date, mealType, status, keyword, page }]
['order', familyId, orderId]
['review', orderId]
['reviews-summary', familyId]
['notifications', familyId, { unreadOnly }]
['preferences', familyId]
```

- `dashboard` 数据 `staleTime` 15 秒；菜品池和菜品类型 60 秒；图片库、设置 5 分钟。
- 写操作成功后按领域精确失效（例如订单提交后失效 `dashboard`、`orders` 与对应 `order`），禁止全量刷新。
- 锁定状态来自服务端 `isLocked`/`locked`；倒计时与「今天/明天」文案可本地渲染，但**是否可写**始终以服务端字段为准。
- 切换账号时调用 `queryClient.clear()` 并清空 Zustand 和 `sessionStorage`。
- 页面筛选和滚动位置按路由保存，返回页面时恢复。
- 客户端不计算最终状态流转；按钮是否显示由当前 `status`、`locked`、`mealResult` 与角色权限共同决定，提交仍由后端校验。

## 12. 视觉与响应式

- 主要设计宽度 375px，必须验证 320px、375px、430px 和 1280px。
- 家庭成员端内容最大宽度 640px；管理端桌面列表最大宽度 1280px。
- 手机端底部导航固定，内容预留 `env(safe-area-inset-bottom)`。
- 所有触控目标至少 44px；移动端正文默认 16px，辅助信息不小于 14px，表单输入保持 16px。
- 状态不能只用颜色表达，必须同时使用文字和图标。
- Ant Design 主题使用克制的暖红作为主操作色、绿色表示已完成、琥珀色表示待处理、灰色表示已锁定；页面背景保持中性，不使用大面积渐变。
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
- 不使用 `dangerouslySetInnerHTML` 渲染用户输入；用户备注、评价、昵称按纯文本显示。
- 生产构建不输出 source map 到公开目录，除非私有错误监控明确需要。
- 不在日志和埋点中记录邀请码、Setup Token、备注全文或评价全文。
- 当前为 HTTP 明文部署（见 `docs/deployment.md` §8）：前端不得承诺传输安全；迁移 HTTPS 前，会话劫持风险由「仅家庭使用」场景兜底。

## 14. 测试要求

### 14.1 单元与组件测试

- 日期范围始终是服务端今天起 4 个自然日；`serverDate` 变化时日期条随之更新。
- 无订单正确显示「待点餐」；`locked=true` 显示「已锁定」且编辑/取消入口禁用。
- `mealResult` 展示正确（未标记/已用餐/未用餐），标记后入口禁用。
- 点菜至少选择一个菜品、同一订单菜品不重复、备注不超过 100 字、数量 1-5。
- 迭代 `ORDER_LOCKED`、`ORDER_VERSION_CONFLICT`、`DATE_OUT_OF_RANGE`、`RESOURCE_VERSION_CONFLICT`、`DISH_IMAGE_IN_USE` 的前端处理正确。
- 评价入口仅在本人且 `mealResult=EATEN` 时出现；24 小时编辑窗口正确。
- 图片上传格式（jpg/png/webp）、大小（≤2MB）预校验和失败重试正确；菜品表单只提交 `imageId`。
- 菜品停用或不适用当前餐次时家庭成员端不能选择该菜，已提交订单仍展示快照。
- 餐次类别为空时菜品表单不能提交；多选早餐/午餐/晚餐能正确传递。
- 左侧类型导航只展示当前餐次下有启用菜品的类型；切换餐次后自动回到「全部」。
- 新建、重命名、停用菜品类型后，类型导航和菜品列表缓存正确失效；历史订单中的类型快照不变。
- 成员菜单编辑权限开关：`admin` 行不显示开关；变更后入口显隐与 403 兜底正确。
- 会话失效或退出后 Query、Zustand 与 `sessionStorage` 同时清空，下一名成员看不到前一会话数据。
- 写操作失败不自动重放；同一次订单提交意图复用 `Idempotency-Key`，用户重新编辑后生成新键。
- 固定栏、弹窗和抽屉的焦点管理、Escape 关闭和 reduced-motion 行为正确。

### 14.2 E2E 测试

1. 管理员首次初始化（Setup Token）并创建菜品、上传图片，菜品立即进入菜品池。
2. 家庭成员使用邀请码 + 昵称加入并提交订单，状态立即为 `PLACED`。
3. 订单日当天 24 点后（模拟服务端时间）订单变为已锁定：家庭成员与管理员均看不到编辑/取消入口，接口返回 `ORDER_LOCKED`。
4. 管理员标记「已用餐」，家庭成员提交评价并在窗口内修改；管理员在评价汇总中查看。
5. 管理员标记「未用餐」并填写备注；重复标记被 `MEAL_RESULT_ALREADY_SET` 拦截。
6. 管理员新建「蔬菜」「牛肉」类型，在菜品编辑中多选类型和餐次类别；家庭成员在午餐页通过左侧类型导航筛选到对应菜品。
7. 家庭成员在订单日之前修改与取消订单（取消填原因）；管理员代改带 `adminOverride.reason`。
8. 两个页面并发编辑时，旧版本提交收到版本冲突提示。
9. 管理员在图片库上传图片、在菜品中复用；尝试删除被引用图片收到引用提示。
10. 管理员为成员开启/关闭菜单编辑权限，成员入口显隐与写权限同步。
11. 会话过期后按当前路由进入正确登录页，重新登录不会恢复上一成员的缓存或草稿。

Playwright 至少覆盖 iPhone 13（390x844）和桌面（1280x800），并检查无横向滚动、底部操作不遮挡内容。

## 15. 构建与交付

- `npm run dev`：本地开发。
- `npm run typecheck`：TypeScript 检查。
- `npm run lint`：代码规范。
- `npm run test`：单元测试。
- `npm run test:e2e`：端到端测试。
- `npm run build`：输出 `dist/`。

生产构建由**同源 Web 服务器**托管（当前部署为 Caddy）：静态资源由 Caddy 提供，`/api/*` 与 `/uploads/*` 反代到 app 容器（`app:3000`），具体规则见 `docs/deployment.md` §9。不使用独立 Nginx 形成双入口；不使用 Service Worker 缓存（见 ADR-FE-008）；静态资源使用内容哈希文件名 + 长缓存，`index.html` 不缓存。

## 16. 前端完成标准

- PRD 中所有 MVP 页面可从手机浏览器完成闭环。
- 不出现过敏信息、套餐、浏览器通知或多家庭入口。
- 所有日期范围以服务端日期为准，只开放今天及未来 3 天。
- 提交后立即显示「已点餐」；订单日当天 24 点后正确展示「已锁定」并禁用写入口。
- 用餐结果标记、评价提交（24 小时内可改）与管理员评价汇总可用。
- 图片只通过私有服务器上传接口保存和展示，且支持图片库复用。
- 菜单编辑权限的授予/收回在成员端与接口层同时生效。
- 页面布局和响应式使用 Tailwind CSS，交互组件使用 Ant Design，代码中不存在直接覆盖 `.ant-*` 的样式。
- `src/api/types.ts` 与 `backend/spec.md` 审查一致，代码中不存在页面级重复 DTO。
- TypeScript strict、lint、单元/组件测试、生产构建和关键流程 E2E 全部通过。
- 320px 至 430px 无内容溢出或遮挡；键盘、焦点、对比度和 reduced-motion 验收通过。

## 17. UI/UX 结构图

### 17.1 家庭成员端信息架构

```mermaid
flowchart TD
  Join[加入家庭<br/>邀请码 + 昵称] --> Today[今日]
  Today --> Meal[选择日期 + 餐次]
  Meal --> Pool[固定菜品池<br/>左侧类型导航]
  Pool --> Confirm[确认点菜<br/>数量/选项/备注]
  Confirm --> Placed[已点餐 PLACED]
  Placed --> Locked[订单日当天 24 点<br/>自动锁定]
  Locked --> Result[管理员标记<br/>已用餐 / 未用餐]
  Result --> Review[实际用餐评价]
  Today --> Orders[订单]
  Orders --> OrderDetail[订单详情<br/>快照/时间线/锁定]
  Today --> Notifications[站内提醒]
  Today --> Me[我的]
  Me --> Preferences[偏好 / 提醒]
  Me --> Manage[菜品池管理<br/>仅 canEditMenu]
```

### 17.2 关键点菜 UX 流程

```mermaid
flowchart LR
  Date[今天至未来 3 天<br/>共 4 个自然日] --> MealType[早餐 / 午餐 / 晚餐]
  MealType --> TypeNav[左侧类型导航<br/>全部 / 蔬菜 / 牛肉 / 猪肉…]
  TypeNav --> Query[读取当前餐次和类型下的启用菜品]
  Query --> Select[多选菜品<br/>数量 / 加料去料]
  Select --> Note[备注]
  Note --> Check{至少选择 1 道菜?}
  Check -- 否 --> Error[提示并停留在当前页]
  Check -- 是 --> Locked{该餐次是否已锁定?}
  Locked -- 是 --> Blocked[只读提示：已锁定不可修改]
  Locked -- 否 --> Submit[提交订单<br/>Idempotency-Key]
  Submit --> Status[立即显示 已点餐]
```

### 17.3 菜品池与图片库维护流程

```mermaid
flowchart LR
  PoolAdmin[菜品池<br/>admin / canEditMenu] --> TypeLibrary[菜品类型库<br/>新增 / 重命名 / 排序 / 停用]
  PoolAdmin --> ImageLib[家庭图片库]
  ImageLib --> Upload[上传新图片 ≤2MB]
  ImageLib --> Reuse[选择已有图片 imageId]
  Upload --> DishForm
  Reuse --> DishForm
  TypeLibrary --> Save[新增 / 编辑菜品<br/>多选类型与餐次]
  DishForm --> Save
  Save --> Immediate[保存成功即生效]
  Immediate --> Cache[失效菜品池缓存]
  Immediate --> Notice{提醒开关开启?}
  Notice -- 是 --> NoticeOn[创建站内提醒]
  Notice -- 否 --> NoticeOff[不创建提醒记录]
  Immediate --> Snapshot[不改动已提交订单快照]
  ImageLib --> Delete{引用计数 = 0?}
  Delete -- 是 --> Deleted[允许删除]
  Delete -- 否 --> InUse[DISH_IMAGE_IN_USE<br/>先解除引用]
```

### 17.4 家庭成员端点菜页布局

```mermaid
flowchart TB
  subgraph Mobile[手机端 375px 点菜页]
    Header[家庭名称 / 当前日期]
    DateStrip[日期条：今天 / 明天 / 后天 / 第 3 天]
    MealTabs[餐次分段：早餐 | 午餐 | 晚餐]
    TypeNav[左侧类型导航：全部 / 蔬菜 / 牛肉 / 猪肉…]
    Filter[右侧补充筛选：关键词 / 口味 / 营养标签]
    DishList[右侧固定菜品池列表]
    DishCard[菜品卡片：图片 / 名称 / 食材 / 标签 / 数量]
    LockedBar[已锁定提示条（locked=true 时）]
    ActionBar[底部固定操作栏：已选数量 + 确认点菜]
    BottomNav[底部导航：今日 / 点菜 / 订单 / 我的]
    Header --> DateStrip --> MealTabs --> TypeNav
    TypeNav --> Filter --> DishList --> DishCard
    DishCard --> LockedBar
    LockedBar --> ActionBar
    ActionBar --> BottomNav
  end
```

### 17.5 管理员工作台布局

```mermaid
flowchart TB
  subgraph AdminDesktop[管理员工作台]
    AdminHeader[家庭名称 / 站内提醒 / 管理员菜单]
    Summary[今日摘要：未点餐 / 待用餐 / 待标记用餐结果]
    Todo[按紧急程度分组的待办列表]
    TodoDetail[订单详情：菜品快照 / 备注 / 时间线 / 锁定状态]
    QuickAction[主操作：标记已用餐 / 未用餐 / 代改代取消]
    AdminNav[侧边导航：工作台 / 菜品池 / 订单 / 设置]
    ReviewSummary[评价汇总]
    AdminHeader --> Summary --> Todo --> TodoDetail --> QuickAction
    AdminNav --> Todo
    AdminNav --> ReviewSummary
  end
```
