# 今天吃什么 - 后端 SDD 实施计划

版本：v1.1  
依据：[后端 SDD / 技术规格](spec.md)、[PRD](../PRD-今天吃什么.md)  
目标：按 SDD 设计基线增量实施 Node.js + SQLite REST API，为 React H5 提供完整 MVP 能力。

> 本计划采用 SDD 的 Stage Gate 流程。每个阶段必须先满足输入约束，再产出可审查的代码/文档/测试，最后通过门禁才能进入下一阶段。若需求、接口或数据语义变化，先回到 `backend/spec.md` 的 SDD 变更流程，不直接修改计划绕过设计基线。

## 0. SDD 执行规则

### 0.1 阶段状态

每个 Phase 使用以下状态：`PENDING` → `IN_PROGRESS` → `IN_REVIEW` → `DONE`。任何门禁失败回到 `IN_PROGRESS`，不得标记完成。

阶段审查必须回答：

- 本阶段实现了哪些 `FR-*` / `NFR-*`？
- 是否改变了 API、数据库、状态机或安全边界？若改变，spec 是否先更新？
- 失败路径、并发路径、迁移和回滚是否有测试？
- 是否生成或更新 OpenAPI、前端类型和运维说明？

### 0.2 全局 Definition of Ready

进入任一阶段前，必须具备：

- 目标需求 ID 和验收条件已在 `backend/spec.md` 中存在。
- 上游依赖阶段已 `DONE`，或明确记录模拟依赖和替换计划。
- 数据变更有迁移策略；接口变更有兼容策略。
- 测试数据不使用生产数据库、真实邀请码、真实评价和真实上传文件。

### 0.3 全局 Definition of Done

阶段完成必须同时满足：

- TypeScript strict、lint 和对应自动化测试通过。
- 错误码、权限、日志脱敏和 requestId 行为已覆盖。
- 事务边界、唯一约束、version 和幂等行为已验证。
- 需求追踪矩阵和本计划的阶段产物已更新。

### 0.4 当前实施状态

| 阶段 | 状态 | 已完成 | 当前门禁/剩余工作 |
| --- | --- | --- | --- |
| Phase 0 | `IN_REVIEW` | Node/TypeScript 工程骨架、环境校验、Express、requestId、错误协议、健康检查 | npm 依赖安装后执行 typecheck、lint、Vitest |
| Phase 1 | `IN_REVIEW` | Drizzle schema、首个 SQL migration、WAL/外键配置、测试目录和数据目录 | 运行 `db:migrate`，验证 Drizzle journal 和空库迁移测试 |
| Phase 2 | `IN_REVIEW` | system status、初始化/加入/管理员访问、会话 Cookie、家庭设置、偏好、餐次和通知设置 | 依赖安装后补认证中间件集成测试、限流测试和跨家庭测试 |
| Phase 3 | `IN_REVIEW` | 自定义类型和固定菜品池、多餐次/多类型筛选、启停、复制、version | 依赖安装后补 API 集成测试和通知事务测试 |
| Phase 4 | `IN_REVIEW` | Sharp 图片处理、WebP、本地私有存储、URL 家庭归属和引用清理 | 依赖安装后补文件安全测试和清理任务测试 |
| Phase 5 | `IN_REVIEW` | 订单创建/修改/取消、日期窗口、截止、快照、幂等和订单查询 | 依赖安装后补并发、幂等和快照集成测试 |
| Phase 6 | `IN_REVIEW` | 状态机、状态日志、事务内提醒/审计、未点餐和出餐超时任务 | 依赖安装后补完整状态流转、任务去重和事务回滚测试 |
| Phase 7 | `IN_REVIEW` | 实际用餐评价、24 小时窗口、评价汇总和 Dashboard | 依赖安装后补权限、窗口和空状态测试 |
| Phase 8 | `IN_PROGRESS` | OpenAPI 路径骨架、统一错误响应、前后端契约入口 | 补全 request/response schema、生成类型和契约差异检查 |
| Phase 9 | `IN_PROGRESS` | Docker、Compose、Caddy、健康检查、备份/恢复、非 root 运行 | 生成 lockfile 后构建镜像并完成私有服务器恢复演练 |

状态说明：`IN_REVIEW` 代表代码已落盘但阶段门禁尚未全部通过；不得据此宣布阶段完成。

## 1. SDD 追踪总览

| 需求组 | 负责阶段 | 关键产物 | 阶段门禁 |
| --- | --- | --- | --- |
| FR-AUTH / NFR-SEC | 0-2 | 配置、迁移、会话、权限中间件 | 初始化/加入/会话/跨家庭测试 |
| FR-DISH-01~03 | 1、3-4 | 类型、固定菜品池、图片处理 | 餐次与类型筛选、版本、上传安全 |
| FR-ORDER / NFR-DATA / NFR-TIME | 1、5-6 | 订单、快照、状态机、幂等 | 唯一订单、截止、并发、状态日志 |
| FR-REVIEW / FR-NOTIFY | 6-7 | 评价、提醒、Dashboard | 权限、窗口、去重、任务补偿 |
| FR-OPS / NFR-OBS / NFR-DEPLOY | 0、8-9 | OpenAPI、日志、Docker、备份 | ready、恢复演练、发布检查 |

### 1.1 阶段输入 / 产物 / 门禁

| 阶段 | 输入 | 核心产物 | 进入下一阶段的门禁 |
| --- | --- | --- | --- |
| Phase 0 | PRD、技术栈、环境约束 | 可启动服务、配置校验、健康检查 | 本地启动、错误协议、静态检查通过 |
| Phase 1 | 数据模型和领域不变量 | schema、migration、测试 DB 工厂 | 空库迁移、WAL、外键、唯一约束通过 |
| Phase 2 | FR-AUTH、会话决策 | 鉴权、家庭、设置 API | 初始化/加入/权限/会话测试通过 |
| Phase 3 | FR-DISH-01~03、筛选规则 | 类型和固定菜品池 API | 多餐次、多类型、停用和 version 测试通过 |
| Phase 4 | 图片存储决策 | 上传、转码、静态资源和清理 | 恶意/损坏/外部文件测试通过 |
| Phase 5 | 订单不变量、时间规则 | 订单 API、快照、幂等 | 截止、唯一、并发、快照测试通过 |
| Phase 6 | 状态机、通知规则 | 状态流转、改菜、通知和定时任务 | 合法流转、事务一致性、去重测试通过 |
| Phase 7 | 评价和 Dashboard 契约 | 评价、汇总和首页接口 | 角色、24 小时窗口、空状态测试通过 |
| Phase 8 | 全部 API 契约 | OpenAPI、生成类型、CI 质量门禁 | 契约生成无差异，完整测试通过 |
| Phase 9 | 部署和恢复约束 | Docker、Caddy、backup/restore | HTTPS、权限、恢复演练通过 |

## 2. 交付范围

### MVP 必须交付

- 管理员首次初始化、管理员会话恢复、孕妇通过邀请码 + 昵称加入。
- 单家庭、单管理员、单孕妇约束。
- 固定菜品池：菜品增删改查、启停、复制、图片上传。
- 菜品适用餐次多选：早餐、午餐、晚餐。
- 家庭自定义菜品类型：新增、重命名、排序、启停；菜品类型多选。
- 孕妇按日期、餐次、菜品类型查询并自定义点菜。
- 未来 3 天范围控制，实际定义为今天起共 4 个自然日。
- 订单创建、修改、取消及 `SUBMITTED -> SERVED -> COMPLETED` 状态流转。
- `CHANGE_REQUIRED` 改菜流程、管理员代点和截止后管理员操作。
- 订单快照、状态日志、审计日志、操作人和时间记录。
- 实际用餐评价：评分、饱腹感、是否愿意再次食用、文字评价。
- 站内提醒、提醒去重、未点餐提醒、出餐超时提醒。
- SQLite WAL、备份恢复、健康检查、结构化日志和 Docker Compose 私有部署。

### 首版可延后

- 订单批量状态更新。
- 菜品池批量编辑。
- 更复杂的评价统计和趋势报表。
- 图片批量上传、拖拽排序的高级交互。

明确不做：过敏/疾病/诊断字段、浏览器推送、短信、微信登录、支付、套餐、多孕妇、多家庭切换、外部对象存储和多实例部署。

## 3. 开发原则

- Route 只负责 HTTP 参数、鉴权和响应；Service 负责业务规则；Repository 负责数据库访问。
- Zod Schema 作为请求和响应校验的单一来源，并生成 OpenAPI 3.1。
- 所有跨表写操作必须使用事务；所有可变实体使用 `version` 乐观锁。
- 服务器时间和 `Asia/Shanghai` 是日期、截止时间和评价窗口的唯一依据。
- 订单展示依赖不可变快照，不因后续菜品编辑而改变历史订单。
- 邀请码、会话 token、评价全文、备注全文和敏感配置不写入日志或审计摘要。
- 所有资源查询必须绑定当前家庭；跨家庭访问统一返回 404。

## 4. 依赖与实施顺序

```text
工程骨架与配置
        ↓
数据库 schema、迁移、seed、事务工具
        ↓
鉴权与家庭空间 ─────────────┐
        ↓                    │
菜品类型 ─→ 固定菜品池 ─→ 图片上传
        ↓                    │
订单、快照、状态机、幂等 ────┘
        ↓
评价、提醒、Dashboard
        ↓
安全加固、备份恢复、OpenAPI、Docker 部署
        ↓
全量验收与发布演练
```

订单模块必须在菜品、类型、家庭、时间工具完成后实现；提醒任务依赖订单状态机和餐次设置；前端联调依赖 OpenAPI 文档和生成类型稳定。

## 5. 阶段计划

### Phase 0：工程初始化与运行基线

目标：服务可以在本地启动，配置错误能在启动阶段被发现。

任务：

- 创建 `backend/package.json`、TypeScript strict 配置、ESLint、Prettier、Vitest。
- 接入 Express 5、Drizzle、better-sqlite3、Zod、Pino、Helmet、限流、Multer、Sharp。
- 实现 `config/env.ts`，校验端口、路径、时区、密钥和生产 HTTPS 配置。
- 实现 `app.ts`、`server.ts`、requestId、中间件注册和统一错误响应。
- 建立 `/health/live`、`/health/ready`，区分进程存活和依赖就绪。
- 维护 `.env.example`，确保不会把密钥写入源码、日志或前端产物。

产物：

- `npm run dev` 可启动。
- `npm run typecheck`、`npm run lint`、`npm test` 有明确结果。
- 空库启动时能报告待迁移状态，不接收业务流量。

验收：缺失关键密钥、生产 HTTP 地址、非法路径和非法时区时启动失败；错误响应包含 `requestId`，不包含堆栈和绝对路径。

### Phase 1：数据库基础与迁移

目标：从空库可靠创建全部 MVP 数据结构。

任务：

- 实现 `db/client.ts`，按 spec 设置 foreign keys、WAL、synchronous、busy timeout。
- 实现 `schema.ts` 和首个 migration：families、members、sessions、meal_settings、dishes、dish_types、dish_type_assignments、uploads、orders、order_items、order_status_logs、meal_reviews、notifications、idempotency_keys、audit_logs。
- 添加单管理员、单孕妇 partial unique index、每餐单订单唯一约束、类型名称大小写不敏感唯一约束。
- 添加跨家庭查询和类型筛选所需索引。
- 实现迁移版本检查，生产使用 `migrate`，禁止启动时自动 `push`。
- 实现测试数据库工厂、事务封装、ULID 生成和 JSON 字段序列化工具。
- 提供最小 seed：三个餐次设置和可选演示菜品，禁止 seed 写入真实邀请码。

验收：迁移可以从空库按顺序执行；重复迁移幂等；外键、唯一索引、版本字段和 WAL 检查测试通过。

### Phase 2：鉴权、家庭与设置

目标：形成可保护后续 API 的家庭会话边界。

任务：

- 实现 `GET /system/status`，返回服务端日期、时间、时区、初始化状态和 API 版本。
- 实现管理员 `POST /setup`：事务创建家庭、管理员、默认餐次、邀请码、会话和审计日志。
- 实现孕妇 `POST /auth/join`：邀请码 HMAC 校验、昵称标准化、单孕妇约束和会话创建。
- 实现 `POST /auth/admin/access`、`GET /auth/me`、`POST /auth/logout`。
- 实现 opaque session token、HMAC digest、滑动续期、绝对过期和撤销。
- 实现 `auth`、`requireRole`、`originGuard`、登录限流和同源写请求保护。
- 实现家庭名称、邀请码轮换、个人偏好、提醒开关和餐次时间设置。

验收：重复初始化、错误邀请码、第二名孕妇、过期会话、跨角色操作和跨家庭访问均被正确拒绝；Cookie 属性符合生产要求。

### Phase 3：菜品类型与固定菜品池

目标：实现长期复用的菜品资产和左侧类型筛选接口。

任务：

- 实现 `dishTypes` 模块：列表、创建、重命名、排序、启用、停用。
- 处理类型名称 Unicode 规范化、首尾空格、家庭内大小写不敏感重复和版本冲突。
- 实现 `dishes` 模块：列表、详情、新增、编辑、复制、启用、停用。
- 校验 `applicableMeals` 非空且去重；校验 `dishTypeIds` 非空且属于当前家庭、处于 ACTIVE。
- 在一个事务内更新菜品字段和 `dish_type_assignments`，避免关联表与菜品主体不一致。
- 实现 `mealType`、`dishTypeId`、关键词、口味、营养和制作时长筛选及稳定排序。
- 管理员允许查看停用菜品和停用类型；孕妇只能看到当前餐次可用的启用数据。
- 实现菜品池更新提醒事件，但先由统一 Notification Service 写入。

验收：午餐类型接口只返回存在午餐可选菜品的启用类型；类型停用后从孕妇端消失；同一道菜可在多个类型下被筛选；不创建任何按日期菜单记录。

### Phase 4：图片上传与静态资源

目标：安全地支持菜品图片落盘并与菜品关联。

任务：

- 实现上传接口的文件大小、扩展名、客户端 MIME 和内容嗅探校验。
- 使用 Sharp 解码、自动旋转、移除 EXIF、限制最长边 1600 px、转换 WebP。
- 生成 ULID 文件名和 `uploads/dishes/YYYY/MM` 相对路径；写入 uploads 元数据。
- 确认上传完成后才移动到正式目录，菜品保存成功后标记 referenced。
- 配置静态资源仅暴露 `/uploads/...`，禁止暴露 SQLite、备份、日志和原始临时目录。
- 实现未引用文件 24 小时后清理和旧图片延迟清理。

验收：非图片、超大图片、损坏图片和外部图片 URL 被拒绝；返回图片可正常访问且响应头包含 WebP、nosniff 和缓存策略。

### Phase 5：订单、快照与幂等

目标：完成孕妇点菜主链路。

任务：

- 实现服务端日期窗口、餐次截止时间和 UTC/上海时区转换。
- 实现 `POST /orders`：请求 hash、Idempotency-Key、菜单可用性校验、订单唯一性和完整快照。
- 实现 `GET /orders`、`GET /orders/:orderId`，按角色限制查询范围并返回状态日志和评价摘要。
- 实现 `PATCH /orders/:orderId`：version 乐观锁、未完成限制、截止规则和新快照。
- 实现取消订单及取消后复用原订单的规则。
- 支持管理员代点、截止后修改和历史未完成订单处理，强制原因字段。
- 将订单创建、订单修改、取消、快照写入、幂等结果、审计日志放入正确事务边界。
- 统一错误码：`ORDER_ALREADY_EXISTS`、`ORDER_VERSION_CONFLICT`、`DATE_OUT_OF_RANGE`、`CUTOFF_PASSED`、`DISH_NOT_AVAILABLE` 等。

验收：孕妇提交后立即为 `SUBMITTED`；重复请求不产生第二笔订单；同日期同餐次不能重复创建；停用/不适用菜品不可下单；菜品后续编辑不改变历史快照。

### Phase 6：状态机、改菜与提醒服务

目标：让管理员可稳定处理订单，并让双方获得站内反馈。

任务：

- 实现显式状态转换表，禁止通过任意字符串直接改状态。
- 实现 `POST /orders/:orderId/status`：合法转换、回退原因、改菜原因、版本校验。
- 实现 `CHANGE_REQUIRED -> SUBMITTED` 的重新点菜流程，保留旧快照和审计摘要。
- 事务内写入订单、状态日志、通知和审计日志。
- 实现 Notification Service：创建、去重、查询、单条已读、全部已读。
- 接入菜品池更新、订单提交、状态变化、改菜、取消、订单修改等事件提醒。
- 实现每分钟 reminder job：餐次提醒、未点餐提醒、已出餐超过 6 小时提醒。
- 所有定时任务使用确定性 dedupe key，失败只记录日志并等待下次补偿。

验收：`SUBMITTED -> SERVED -> COMPLETED` 只允许管理员推进；非法旁路被拒绝；每次状态变化同时生成日志、通知和审计记录；进程重启不会重复生成提醒。

### Phase 7：评价与 Dashboard

目标：补齐实际用餐闭环和首页汇总接口。

任务：

- 实现 `PUT /orders/:orderId/review`，校验订单完成、所属孕妇、唯一评价和 24 小时编辑窗口。
- 实现评价查询及管理员评价汇总，按菜品快照/菜品 ID 汇总但不泄露评价全文给其他角色。
- 实现 `GET /dashboard?date=YYYY-MM-DD`，按角色返回三餐、订单、可选菜品数量、截止时间和待办。
- 处理无订单、已截止、已完成待评价和已取消等首页状态。

验收：管理员不能提交评价；未完成订单不能评价；24 小时后更新被拒绝；Dashboard 不创建“待点餐”伪订单。

### Phase 8：OpenAPI、前后端联调与质量门禁

目标：形成可供 React 前端消费的稳定接口契约。

任务：

- 为所有 API 建立 Zod request/response schema 和 route contract。
- 生成 OpenAPI 3.1 JSON，使用 openapi-typescript 生成前端类型。
- 补齐统一成功响应、错误响应、分页、空值和枚举文档。
- 使用 Supertest + 独立临时 SQLite 做 API 集成测试。
- 使用 Vitest 覆盖日期、状态机、邀请码、评价窗口、输入校验、图片 URL 白名单等纯业务规则。
- 使用并发测试验证订单唯一约束、WAL 读写、幂等和 version 冲突。
- 在 CI 中执行 typecheck、lint、unit、integration、migration-from-empty-db、OpenAPI 生成和差异检查。

验收：前端可只依据 OpenAPI 生成类型完成请求；契约变更会在 CI 中暴露；测试不使用生产数据库路径。

### Phase 9：私有服务器部署与恢复演练

目标：可通过 HTTPS 直连部署，不依赖 VPN。

任务：

- 编写多阶段 `Dockerfile`，Node 进程以非 root 用户运行。
- 编写 Docker Compose：app + Caddy，持久化 `/app/data`。
- 配置 HTTPS、SPA fallback、`/api/*` 和 `/uploads/*` 转发及请求体限制。
- 实现 SQLite Online Backup API、临时文件原子重命名、7 天保留和 CLI backup/restore。
- 完善 SIGTERM 优雅退出：停止接收请求、等待事务、关闭数据库。
- 验证 `/health/ready` 依赖检查、迁移失败时不接收流量、日志轮转和目录权限。
- 进行一次完整发布演练：空库迁移、初始化、孕妇加入、点菜、状态流转、评价、备份、恢复、再次启动。

验收：公网只暴露 80/443；数据库、备份和图片不可直接下载；恢复后的订单快照、状态日志、评价和菜品池数据完整。

## 6. 测试矩阵

| 层级 | 重点 | 必须覆盖 |
| --- | --- | --- |
| 单元 | 纯规则 | 日期窗口、截止时间、状态机、邀请码 HMAC、评价窗口、输入严格校验 |
| Repository | 数据约束 | 外键、唯一键、partial unique index、类型关联、version、迁移顺序 |
| Service | 事务一致性 | 订单 + 快照 + 日志 + 通知 + 审计、菜品 + 类型关联、幂等响应 |
| API 集成 | 权限和协议 | 初始化、加入、角色权限、跨家庭 404、错误码、Cookie、Origin |
| 文件 | 安全处理 | 图片嗅探、Sharp 转码、外部 URL 拒绝、未引用清理 |
| 任务 | 可重复执行 | 未点餐/超时提醒 dedupe、任务失败补偿、进程重启 |
| 部署 | 运维 | Docker 启动、迁移失败、健康检查、备份恢复、优雅退出 |

最低关键场景：

1. 初始化只能成功一次，管理员会话可恢复。
2. 第二个不同昵称的孕妇加入被拒绝，相同昵称可重新登录。
3. 同日期同餐次重复下单、幂等重试和并发下单均不会产生重复订单。
4. 孕妇截止后不能创建、修改、取消；管理员带原因可以代操作。
5. 菜品类型多选、餐次多选、停用类型和停用菜品规则正确。
6. 订单快照不会被菜品重命名、停用或类型变化污染。
7. 状态流转、改菜、日志、提醒和审计记录完整。
8. 完成后评价可创建，24 小时内可更新，过期不能更新。
9. 跨家庭资源访问不泄露资源存在性。
10. 备份恢复后数据和迁移版本一致。

## 7. 推荐提交拆分

每个提交保持单一职责，推荐顺序：

1. `chore(backend): bootstrap express typescript config`
2. `feat(db): add sqlite schema and migrations`
3. `feat(auth): add setup join and sessions`
4. `feat(family): add settings and preferences`
5. `feat(dish-types): add custom dish type management`
6. `feat(dishes): add fixed dish pool APIs`
7. `feat(uploads): add image processing and storage`
8. `feat(orders): add order creation snapshots and idempotency`
9. `feat(order-state): add transitions change-required and audit logs`
10. `feat(notifications): add event and scheduled reminders`
11. `feat(reviews): add meal reviews and dashboard`
12. `docs(api): generate openapi contract`
13. `test(backend): complete unit repository and api coverage`
14. `chore(deploy): add docker backup restore and release checks`

## 8. 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| SQLite 写冲突 | 订单或状态更新失败 | WAL、busy timeout、短事务、version 和重试提示 |
| 日期跨日/时区错误 | 错误开放或关闭点餐 | 所有业务日期由服务器计算，统一时区单测覆盖夏令时无关场景 |
| 菜品编辑污染历史订单 | 历史数据不可追溯 | 下单时完整快照，禁止订单展示回查当前菜品名称 |
| 重复提醒 | 用户收到大量重复消息 | 确定性 dedupe key + 唯一约束 + 任务幂等 |
| 图片恶意文件 | 服务器安全风险 | Sharp 解码后才落盘，限制格式、大小、目录和响应头 |
| 管理员 override 过度 | 业务审计不完整 | 所有截止后修改、回退、恢复和代点强制原因并写审计 |
| 迁移失败导致半可用 | 数据或服务异常 | 发布前迁移演练，ready 检查版本，失败时拒绝业务流量 |
| 私有服务器暴露数据 | 隐私泄露 | HTTPS、同源写保护、目录隔离、非 root、日志脱敏、备份权限控制 |

## 9. 后端完成定义

- `backend/spec.md` 中的 MVP API 全部实现并纳入 OpenAPI。
- 所有输入经过 Zod 校验，所有路由经过角色和家庭边界校验。
- 空库迁移、单家庭约束、订单唯一约束、类型关联和版本并发控制测试通过。
- 孕妇提交即 `SUBMITTED`，状态机无非法旁路，历史订单快照不可变。
- 评价、提醒、审计、备份和恢复均有自动化测试或演练记录。
- 生产部署通过 HTTPS 直连，不依赖 VPN，不暴露数据库、备份和原图目录。
- CI 中 typecheck、lint、单元测试、数据库测试、API 集成测试和 OpenAPI 检查全部通过。
