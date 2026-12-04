# 今天吃什么 - 后端 SDD 实施计划

版本：v1.2  
依据：[后端 SDD / 技术规格](spec.md)（v1.4）、[PRD](../PRD-今天吃什么.md)（v1.6）  
目标：按 SDD 设计基线增量实施 Node.js + SQLite REST API，为 React H5 提供完整 MVP 能力。重点变更：订单状态简化为 `PENDING/PLACED` 并支持订单日 0 点自动锁定、家庭管理员可为成员授予菜单编辑权限、菜品图片统一接入家庭图片库、菜品不再支持可选份量。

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
| Phase 1 | `IN_REVIEW` | Drizzle schema、首个 SQL migration、WAL/外键配置、测试目录和数据目录；`members` 调整为 `ADMIN/MEMBER` + `can_edit_menu`；新增 `dish_images` 家庭图片库表；`orders`/`order_items` 改造为 `PENDING/PLACED` + `locked` + `mealResult`，移除 `cutoff_time` / `default_serving` / `serving` 字段 | 运行 `db:migrate`，验证 Drizzle journal、空库迁移测试和 `members`/`dish_images`/`orders` 模型变更脚本 |
| Phase 2 | `IN_REVIEW` | system status、初始化/加入/管理员访问、会话 Cookie、家庭设置、偏好、餐次和通知设置 | 依赖安装后补认证中间件集成测试、限流测试、跨家庭测试和菜单编辑权限矩阵测试 |
| Phase 3 | `IN_REVIEW` | 自定义类型和固定菜品池、多餐次/多类型筛选、启停、复制、version；菜品写权限扩展为 admin 或 `can_edit_menu` | 依赖安装后补 API 集成测试、通知事务测试和权限边界测试 |
| Phase 4 | `IN_REVIEW` | Sharp 图片处理、WebP、本地私有存储、URL 家庭归属、引用计数与延迟清理；图片路径改为 `uploads/dish-images/...` | 依赖安装后补文件安全测试、引用计数测试、清理任务测试 |
| Phase 5 | `IN_REVIEW` | 订单创建/修改/取消、订单日 0 点锁定写入、日期窗口、快照、幂等和订单查询；订单项移除 `serving` | 依赖安装后补并发、幂等、快照、订单日锁定集成测试 |
| Phase 6 | `IN_REVIEW` | 状态机（`PENDING/PLACED` + `locked` + `mealResult`）、状态日志、事务内提醒/审计、订单日 0 点锁定扫描任务、未点餐和用餐结果缺失提醒 | 依赖安装后补状态流转、任务去重、事务回滚、订单日锁定扫描测试 |
| Phase 7 | `IN_REVIEW` | 实际用餐评价（仅 `mealResult=EATEN` 后可提交）、24 小时窗口、评价汇总和 Dashboard | 依赖安装后补权限、窗口、空状态、EATEN 前置条件测试 |
| Phase 8 | `IN_PROGRESS` | OpenAPI 路径骨架、统一错误响应、前后端契约入口；新增 `/dish-images`、`/family/members`、`/family/members/:id/menu-edit`、`/orders/:id/meal-result` 等路由 | 补全 request/response schema、生成类型和契约差异检查 |
| Phase 9 | `IN_PROGRESS` | Docker、Compose、Caddy、健康检查、备份/恢复、非 root 运行 | 生成 lockfile 后构建镜像并完成私有服务器恢复演练 |

状态说明：`IN_REVIEW` 代表代码已落盘但阶段门禁尚未全部通过；不得据此宣布阶段完成。spec v1.4 引入的字段废弃（如 `cutoffAt`、`serving`、`DINER`）和新增接口（菜单编辑权限、家庭图片库、用餐结果）需在各阶段门禁中显式覆盖。

## 1. SDD 追踪总览

| 需求组 | 负责阶段 | 关键产物 | 阶段门禁 |
| --- | --- | --- | --- |
| FR-AUTH / NFR-SEC | 0-2 | 配置、迁移、会话、权限中间件 | 初始化/加入/会话/跨家庭测试 |
| FR-PERMISSION-01 | 2、3、4 | 菜单编辑权限 API、菜品/类型/图片库权限矩阵 | 多成员矩阵、开关立即生效、审计日志 |
| FR-DISH-01~04 | 1、3-4 | 类型、固定菜品池、家庭图片库（`dish_images`）、菜品 `imageId` 引用 | 餐次与类型筛选、版本、上传安全、引用计数 |
| FR-ORDER / NFR-DATA / NFR-TIME | 1、5-6 | 订单、快照、`PENDING/PLACED` + `locked` + `mealResult`、幂等、订单日 0 点锁定 | 唯一订单、订单日锁定、并发、状态日志、用餐结果 |
| FR-REVIEW / FR-NOTIFY | 6-7 | 评价、提醒、Dashboard | `EATEN` 前置、24h 窗口、去重、任务补偿 |
| FR-OPS / NFR-OBS / NFR-DEPLOY | 0、8-9 | OpenAPI、日志、Docker、备份 | ready、恢复演练、发布检查 |

### 1.1 阶段输入 / 产物 / 门禁

| 阶段 | 输入 | 核心产物 | 进入下一阶段的门禁 |
| --- | --- | --- | --- |
| Phase 0 | PRD、技术栈、环境约束 | 可启动服务、配置校验、健康检查 | 本地启动、错误协议、静态检查通过 |
| Phase 1 | 数据模型和领域不变量 | schema、migration、测试 DB 工厂 | 空库迁移、WAL、外键、唯一约束、`members` 单 ADMIN 唯一约束、`dish_images` 引用计数通过 |
| Phase 2 | FR-AUTH、菜单编辑权限、会话决策 | 鉴权、家庭、成员管理、菜单编辑权限、设置 API | 初始化/加入/多成员/权限开关/会话测试通过 |
| Phase 3 | FR-DISH-01~03、筛选规则、菜单编辑权限 | 类型和固定菜品池 API，写权限扩展为 admin 或 `can_edit_menu` | 多餐次、多类型、停用、version、权限边界测试通过 |
| Phase 4 | FR-DISH-04、家庭图片库决策 | `/dish-images` 上传/查询/删除、转码、引用计数、静态资源、清理 | 恶意/损坏/外部文件、引用计数、跨家庭测试通过 |
| Phase 5 | 订单不变量、订单日锁定规则、时间语义 | 订单 API（含 `locked`）、快照、幂等、用餐结果接口 | 订单日 0 点锁定、唯一、并发、快照、不含 `serving` 测试通过 |
| Phase 6 | 状态机、订单日锁定任务、通知规则 | 状态流转（`PENDING/PLACED` + `locked` + `mealResult`）、通知、定时任务、订单日锁定扫描 | 合法流转、事务一致性、订单日扫描去重、用餐结果缺失提醒测试通过 |
| Phase 7 | 评价和 Dashboard 契约 | 评价（`EATEN` 前置）、汇总、首页接口 | 角色、24 小时窗口、空状态、EATEN 前置测试通过 |
| Phase 8 | 全部 API 契约 | OpenAPI、生成类型、CI 质量门禁 | 契约生成无差异，完整测试通过；`/dish-images`、`/family/members` 全部进入 OpenAPI |
| Phase 9 | 部署和恢复约束 | Docker、Caddy、backup/restore | HTTPS、权限、恢复演练通过 |

## 2. 交付范围

### MVP 必须交付

- 管理员首次初始化、管理员会话恢复、家庭成员通过邀请码 + 昵称加入；家庭可有任意数量的 `MEMBER` 成员。
- 单管理员唯一约束；`MEMBER` 数量不限，管理员可为成员授予或收回菜单编辑权限。
- 固定菜品池：菜品增删改查、启停、复制；写权限对 admin 或 `can_edit_menu=true` 的成员开放。
- 菜品适用餐次多选：早餐、午餐、晚餐。
- 家庭自定义菜品类型：新增、重命名、排序、启停；菜品类型多选。
- 家庭图片库 `dish_images`：上传、查询、按引用计数删除；菜品通过 `imageId` 引用图片库。
- 家庭成员按日期、餐次、菜品类型查询并自定义点菜。
- 未来 3 天范围控制，实际定义为今天起共 4 个自然日。
- 订单状态：仅 `PENDING/PLACED`；订单日 0 点起 `locked=true`，服务端拒绝订单内容、备注、取消写操作。
- 用餐结果：管理员在订单详情中标记 `EATEN` 或 `UNEATEN` 及备注；同一订单仅允许一次，不可撤销。
- 订单日之前的代点、代为修改、代为取消要求 `adminOverride.reason`；订单日及之后任何代操作均被拒绝。
- 订单快照、状态日志、审计日志、操作人和时间记录；订单项不再保存 `serving` 字段。
- 实际用餐评价：仅订单 `mealResult=EATEN` 后由点餐人创建，24 小时内可更新，管理员不点餐、无评价权限。
- 站内提醒、提醒去重、未点餐提醒、订单日到达锁定提醒、用餐结果缺失提醒。
- SQLite WAL、备份恢复、健康检查、结构化日志和 Docker Compose 私有部署。

### 首版可延后

- 用餐结果批量标记。
- 菜品池批量编辑。
- 更复杂的评价统计和趋势报表。
- 图片批量上传、拖拽排序的高级交互。

明确不做：过敏/疾病/诊断字段、浏览器推送、短信、微信登录、支付、套餐、多家庭切换、外部对象存储、多实例部署；订单项不支持份量；订单状态不引入 `SERVED/COMPLETED/CHANGE_REQUIRED` 等中间态。

## 3. 开发原则

- Route 只负责 HTTP 参数、鉴权和响应；Service 负责业务规则；Repository 负责数据库访问。
- Zod Schema 作为请求和响应校验的单一来源，并生成 OpenAPI 3.1。
- 所有跨表写操作必须使用事务；所有可变实体使用 `version` 乐观锁；订单更新必须额外包含 `locked = 0` 条件。
- 服务器时间和 `Asia/Shanghai` 是日期、订单日锁定和评价窗口的唯一依据；不再使用餐次截止时间。
- 订单展示依赖不可变快照，不因后续菜品编辑而改变历史订单；订单项不再包含 `serving`。
- 邀请码、会话 token、评价全文、备注全文和敏感配置不写入日志或审计摘要。
- 菜单编辑权限（`can_edit_menu`）是普通 `MEMBER` 的独立开关，权限校验集中在中间件和 Service 层；菜单编辑类操作必须写入审计。
- 所有资源查询必须绑定当前家庭；跨家庭访问统一返回 404；菜品图片引用必须限制在当前家庭。

## 4. 依赖与实施顺序

```text
工程骨架与配置
        ↓
数据库 schema、迁移、seed、事务工具（含 dish_images、orders.locked/mealResult）
        ↓
鉴权、家庭空间、成员管理与菜单编辑权限 ─┐
        ↓                                │
菜品类型 ─→ 固定菜品池（支持 imageId） ─→ 家庭图片库
        ↓                                │
订单、订单日锁定、用餐结果、快照、幂等 ──┘
        ↓
评价（EATEN 前置）、提醒、Dashboard
        ↓
安全加固、备份恢复、OpenAPI、Docker 部署
        ↓
全量验收与发布演练
```

订单模块必须在菜品、类型、家庭图片库、时间工具完成后实现；菜单编辑权限在 Phase 2 即在数据层落库，但菜品/类型/图片库相关写接口的鉴权要在 Phase 3-4 中实际生效。提醒任务依赖订单状态机、订单日 0 点锁定扫描任务和餐次设置；前端联调依赖 OpenAPI 文档和生成类型稳定。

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
- 实现 `schema.ts` 和首个 migration：families、members（含 `role=ADMIN/MEMBER` + `can_edit_menu`）、sessions、meal_settings（仅保留 `reminder_times_json`，无 `cutoff_time`）、dishes（移除 `default_serving`/`serving_note`，新增 `image_id` 引用 `dish_images`）、dish_types、dish_type_assignments、dish_images（含 `reference_count`）、orders（新增 `locked`、`meal_result`、`meal_result_note`、`meal_result_at`、`meal_result_by`、`last_modified_at`、`last_modified_by`、`cancel_reason`，移除 `expected_at`/`completed_at`）、order_items（移除 `serving`）、order_status_logs（改为 `event` 事件类型）、meal_reviews、notifications、idempotency_keys、audit_logs。
- 添加单管理员 partial unique index、每餐单订单唯一约束、类型名称大小写不敏感唯一约束、`dish_images.reference_count >= 0` 检查约束。
- 添加跨家庭查询、类型筛选、图片引用计数、订单日锁定扫描（`(status, locked, order_date)`）所需索引。
- 实现迁移版本检查，生产使用 `migrate`，禁止启动时自动 `push`。
- 实现测试数据库工厂、事务封装、ULID 生成和 JSON 字段序列化工具。
- 提供最小 seed：三个餐次设置和可选演示菜品，禁止 seed 写入真实邀请码。

验收：迁移可以从空库按顺序执行；重复迁移幂等；外键、唯一索引、版本字段和 WAL 检查测试通过；`members` 允许多名 `MEMBER`、`dish_images.reference_count` 不为负、订单 `locked` 写保护条件验证通过。

### Phase 2：鉴权、家庭、成员管理与菜单编辑权限

目标：形成可保护后续 API 的家庭会话边界，并在数据层落库多成员与菜单编辑权限。

任务：

- 实现 `GET /system/status`，返回服务端日期、时间、时区、初始化状态和 API 版本。
- 实现管理员 `POST /setup`：事务创建家庭、管理员（`can_edit_menu=true`）、默认餐次（无 `cutoff_time`）、邀请码、会话和审计日志。
- 实现家庭成员 `POST /auth/join`：邀请码 HMAC 校验、昵称标准化、多 `MEMBER` 加入（不同昵称可对应不同成员；相同昵称视为重新登录）和会话创建。
- 实现 `POST /auth/admin/access`、`GET /auth/me`、`POST /auth/logout`。
- 实现 `GET /family/members`，列出当前家庭全部成员，标注 `role` 和 `canEditMenu`。
- 实现 `PATCH /family/members/:memberId/menu-edit`，仅 admin 可调用；同一事务内更新 `can_edit_menu` 并写入 `MEMBER_MENU_EDIT_GRANTED` / `MEMBER_MENU_EDIT_REVOKED` 审计。
- 实现 opaque session token、HMAC digest、滑动续期、绝对过期和撤销。
- 实现 `auth`、`requireRole`、`requireMenuEdit`、`originGuard`、登录限流和同源写请求保护。
- 实现家庭名称、邀请码轮换、个人偏好、提醒开关和餐次提醒时间设置（餐次不再保存截止时间）。

验收：重复初始化、错误邀请码、过期会话、跨角色操作和跨家庭访问均被正确拒绝；同一家庭可加入多个不同昵称的 `MEMBER`；菜单编辑权限开启后菜品/类型/图片库写接口允许该成员调用，关闭后立即返回 403；权限变更写入审计。

### Phase 3：菜品类型与固定菜品池

目标：实现长期复用的菜品资产和左侧类型筛选接口，扩展写权限为 admin 或 `can_edit_menu`。

任务：

- 实现 `dishTypes` 模块：列表、创建、重命名、排序、启用、停用；写接口要求 admin 或 `can_edit_menu=true`。
- 处理类型名称 Unicode 规范化、首尾空格、家庭内大小写不敏感重复和版本冲突。
- 实现 `dishes` 模块：列表、详情、新增、编辑、复制、启用、停用；写接口要求 admin 或 `can_edit_menu=true`。
- 校验 `applicableMeals` 非空且去重；校验 `dishTypeIds` 非空且属于当前家庭、处于 ACTIVE；`imageId` 必须是当前家庭 `dish_images` 中引用正常的图片。
- 在一个事务内更新菜品字段、`dish_type_assignments` 和 `dish_images.reference_count`（旧图 -1 保护 ≥ 0，新图 +1），避免引用计数与菜品主体不一致。
- 实现 `mealType`、`dishTypeId`、关键词、口味、营养和制作时长筛选及稳定排序。
- 不再校验或保存 `defaultServing` / `servingNote` 字段；菜品卡片和接口响应不返回份量。
- admin 或具备菜单编辑权限的成员允许查看停用菜品和停用类型；家庭成员只能看到当前餐次可用的启用数据。
- 实现菜品池更新提醒事件，由统一 Notification Service 写入；接收人为所有 `MEMBER`。

验收：午餐类型接口只返回存在午餐可选菜品的启用类型；类型停用后从家庭成员端消失；同一道菜可在多个类型下被筛选；不创建任何按日期菜单记录；菜品切换图片后旧图引用计数正确递减，新图递增；`can_edit_menu` 关闭后菜品写接口返回 403。

### Phase 4：家庭图片库与静态资源

目标：建立家庭级 `dish_images` 图片库，作为菜品图片的唯一来源；支持上传、查询、按引用计数删除。

任务：

- 实现 `POST /dish-images`：要求 admin 或 `can_edit_menu=true`；进行文件大小、扩展名、客户端 MIME 和内容嗅探校验。
- 使用 Sharp 解码、自动旋转、移除 EXIF、限制最长边 1600 px、转换 WebP。
- 生成 ULID 文件名和 `uploads/dish-images/YYYY/MM` 相对路径；写入 `dish_images` 元数据并初始化 `reference_count=0`、`uploaded_by`。
- 实现 `GET /dish-images`：分页查询当前家庭图片库；返回图片元数据、引用次数。
- 实现 `DELETE /dish-images/:dishImageId`：`reference_count > 0` 时返回 `DISH_IMAGE_IN_USE`；仅当计数为 0 时允许物理删除。
- 菜品保存时在同一事务内更新 `reference_count`：旧图 -1（保护 ≥ 0）、新图 +1；订单快照中只保存 `relative_path`，不受图片库延迟删除影响。
- 配置静态资源仅暴露 `/uploads/...`，禁止暴露 SQLite、备份、日志和原始临时目录。
- 实现 `reference_count=0` 且创建超过 24 小时的图片延迟清理；清理任务需先确认无任何订单快照引用 `relative_path`。

验收：非图片、超大图片、损坏图片和外部图片 URL 被拒绝；返回图片可正常访问且响应头包含 WebP、nosniff 和缓存策略；`reference_count` 边界与并发加减测试通过；菜品切换图片后旧图不立即物理删除、待引用清零后再清理。

### Phase 5：订单、订单日锁定、用餐结果与幂等

目标：完成家庭成员点菜主链路，并支持订单日 0 点起自动锁定；新增用餐结果接口。

任务：

- 实现服务端日期窗口（今天至今天 +3 天）、订单日 0 点锁定判定和 UTC/上海时区转换；移除餐次截止时间逻辑。
- 实现 `POST /orders`：请求 hash、Idempotency-Key、菜单可用性校验、订单唯一性、完整快照（不含 `serving`）和订单日志 `event=SUBMIT`。
- 实现 `GET /orders`、`GET /orders/:orderId`，按角色限制查询范围并返回状态日志、用餐结果和评价摘要。
- 实现 `PATCH /orders/:orderId`：version 乐观锁 + `locked = 0` 条件；订单日及之后返回 422 `ORDER_LOCKED`；订单日之前生成新快照并写 `event=MODIFY` 日志。
- 实现 `POST /orders/:orderId/cancel`：订单日之前允许本人或 admin 取消；订单日及之后返回 422 `ORDER_LOCKED`；取消写 `event=CANCEL` 日志与 `cancel_reason`。
- 实现 `POST /orders/:orderId/meal-result` 和 P1 `PATCH /orders/batch/meal-result`：仅 admin；`EATEN` / `UNEATEN` 二选一；同一订单重复提交返回 `MEAL_RESULT_ALREADY_SET`；写 `event=MEAL_RESULT` 日志。
- 实现订单日之前的代点 / 代为修改 / 代为取消 `adminOverride.reason` 强制校验；订单日及之后任何代操作均被拒绝。
- 将订单创建、订单修改、取消、用餐结果、快照写入、幂等结果、审计日志放入正确事务边界。
- 统一错误码：`ORDER_ALREADY_EXISTS`、`ORDER_VERSION_CONFLICT`、`ORDER_LOCKED`、`MEAL_RESULT_ALREADY_SET`、`DATE_OUT_OF_RANGE`、`DISH_NOT_AVAILABLE`、`DISH_IMAGE_IN_USE` 等。

验收：家庭成员提交后立即为 `PLACED`；重复请求不产生第二笔订单；同日期同餐次不能重复创建；停用/不适用菜品不可下单；菜品后续编辑不改变历史快照；订单日 0 点起 `PATCH` / `cancel` 返回 `ORDER_LOCKED`；订单项无 `serving` 字段；用餐结果重复标记返回 `MEAL_RESULT_ALREADY_SET`。

### Phase 6：状态机、订单日锁定任务与提醒服务

目标：让管理员可稳定处理订单，并让双方获得站内反馈；订单状态机简化为 `PENDING/PLACED` + `locked` + `mealResult`。

任务：

- 移除 `SERVED` / `COMPLETED` / `CHANGE_REQUIRED` 等状态；引入 `order_status_logs.event` 事件类型（`SUBMIT` / `MODIFY` / `CANCEL` / `LOCK` / `MEAL_RESULT`）。
- 不再实现 `POST /orders/:orderId/status`；订单状态由创建、修改、取消、订单日 0 点锁定扫描、用餐结果标记驱动。
- 实现订单日 0 点锁定定时任务：每分钟扫描 `status=PLACED AND locked=0 AND order_date <= today` 的订单，事务内置 `locked=1` 并写 `event=LOCK` 日志和 `ORDER_LOCKED` 通知。
- 移除"已出餐超过 6 小时"提醒；新增"订单日到达但未标记用餐结果"提醒。
- 实现 Notification Service：创建、去重、查询、单条已读、全部已读。
- 接入 `DISH_POOL_UPDATED`（所有 `MEMBER` 接收）、`ORDER_SUBMITTED`、`ORDER_MODIFIED`、`ORDER_CANCELLED`、`ORDER_LOCKED`、`MEAL_RESULT_MARKED`、`MISSING_ORDER`、`DISH_IMAGE_UPDATED` 等事件提醒。
- 实现每分钟 reminder job：餐次提醒、未点餐提醒、订单日到达锁定提醒、用餐结果缺失提醒。
- 所有定时任务使用确定性 dedupe key（如 `order-locked:{familyId}:{orderId}:{orderDate}`、`meal-result-pending:{familyId}:{orderId}:{orderDate + 1d}`），失败只记录日志并等待下次补偿。

验收：订单生命周期事件全部通过 `order_status_logs.event` 记录；订单日 0 点锁定任务幂等、不重复发通知；进程重启不会重复生成提醒；状态机不存在 `SERVED` / `COMPLETED` / `CHANGE_REQUIRED` 旁路。

### Phase 7：评价与 Dashboard

目标：补齐实际用餐闭环和首页汇总接口；评价条件改为 `mealResult=EATEN`。

任务：

- 实现 `PUT /orders/:orderId/review`：校验订单 `meal_result=EATEN`、所属点餐人、唯一评价和 24 小时编辑窗口；管理员不点餐，无评价权限。
- 实现评价查询及管理员评价汇总，按菜品快照/菜品 ID 汇总但不泄露评价全文给其他角色。
- 实现 `GET /dashboard?date=YYYY-MM-DD`：按角色返回三餐、订单、可用菜品数量、`orderDate`、`isLocked` 和待办；不再返回 `cutoffAt`。
- 处理无订单、订单日已到、订单日已过未标记用餐结果、已用餐待评价和已取消等首页状态。

验收：管理员不能提交评价；`mealResult` 不为 `EATEN` 时不能评价；24 小时后更新被拒绝；Dashboard 不创建“待点餐”伪订单；锁定订单正确返回 `isLocked=true`。

### Phase 8：OpenAPI、前后端联调与质量门禁

目标：形成可供 React 前端消费的稳定接口契约，覆盖 spec v1.4 的全部新增与变更接口。

任务：

- 为所有 API 建立 Zod request/response schema 和 route contract，重点覆盖 `/dish-images`、`/family/members`、`/family/members/:memberId/menu-edit`、`/orders/:orderId/meal-result`、`PATCH /orders/batch/meal-result` 等新增接口。
- 生成 OpenAPI 3.1 JSON，使用 openapi-typescript 生成前端类型；同步更新错误码、状态机事件类型、订单日锁定语义和图片库枚举。
- 补齐统一成功响应、错误响应、分页、空值和枚举文档；明确 `ORDER_LOCKED`、`MEAL_RESULT_ALREADY_SET`、`DISH_IMAGE_IN_USE` 等错误码定义。
- 使用 Supertest + 独立临时 SQLite 做 API 集成测试。
- 使用 Vitest 覆盖日期窗口、订单日 0 点锁定、邀请码、评价窗口（`EATEN` 前置）、输入校验、图片 URL 白名单、`canEditMenu` 矩阵等纯业务规则。
- 使用并发测试验证订单唯一约束、WAL 读写、幂等、version + `locked=0` 写保护冲突。
- 在 CI 中执行 typecheck、lint、unit、integration、migration-from-empty-db、OpenAPI 生成和差异检查。

验收：前端可只依据 OpenAPI 生成类型完成请求；契约变更会在 CI 中暴露；测试不使用生产数据库路径；新增与变更接口全部进入 OpenAPI。

### Phase 9：私有服务器部署与恢复演练

目标：可通过 HTTPS 直连部署，不依赖 VPN。

任务：

- 编写多阶段 `Dockerfile`，Node 进程以非 root 用户运行。
- 编写 Docker Compose：app + Caddy，持久化 `/app/data`。
- 配置 HTTPS、SPA fallback、`/api/*` 和 `/uploads/*` 转发及请求体限制。
- 实现 SQLite Online Backup API、临时文件原子重命名、7 天保留和 CLI backup/restore。
- 完善 SIGTERM 优雅退出：停止接收请求、等待事务、关闭数据库。
- 验证 `/health/ready` 依赖检查、迁移失败时不接收流量、日志轮转和目录权限。
- 进行一次完整发布演练：空库迁移、初始化、家庭成员加入、菜单编辑权限授予、菜品 / 菜品类型 / 家庭图片库维护、点菜、订单日 0 点自动锁定、用餐结果标记、评价、备份、恢复、再次启动。

验收：公网只暴露 80/443；数据库、备份和图片不可直接下载；恢复后的订单快照、状态日志、评价和菜品池数据完整。

## 6. 测试矩阵

| 层级 | 重点 | 必须覆盖 |
| --- | --- | --- |
| 单元 | 纯规则 | 日期窗口、订单日 0 点锁定判定、邀请码 HMAC、评价窗口（`EATEN` 前置）、`canEditMenu` 矩阵、图片 URL 白名单、引用计数边界 |
| Repository | 数据约束 | 外键、唯一键、单 ADMIN partial unique index、类型关联、`dish_images.reference_count`、订单 `locked` 写保护、迁移顺序 |
| Service | 事务一致性 | 订单 + 快照 + 日志 + 通知 + 审计、菜品 + 类型关联 + 图片引用计数、幂等响应、菜单编辑权限审计 |
| API 集成 | 权限和协议 | 初始化、加入、多 `MEMBER`、角色权限、菜单编辑权限矩阵、跨家庭 404、错误码（`ORDER_LOCKED` / `MEAL_RESULT_ALREADY_SET` / `DISH_IMAGE_IN_USE` 等）、Cookie、Origin |
| 文件 | 安全处理 | 图片嗅探、Sharp 转码、外部 URL 拒绝、`reference_count` 边界、引用清零延迟清理 |
| 任务 | 可重复执行 | 订单日 0 点锁定扫描、未点餐/用餐结果缺失提醒 dedupe、任务失败补偿、进程重启 |
| 部署 | 运维 | Docker 启动、迁移失败、健康检查、备份恢复、优雅退出 |

最低关键场景：

1. 初始化只能成功一次，管理员会话可恢复。
2. 同一家庭可加入多名不同昵称的 `MEMBER`；相同昵称可重新登录；管理员可为成员开启或关闭菜单编辑权限并写审计。
3. 同日期同餐次重复下单、幂等重试和并发下单均不会产生重复订单。
4. 订单日 0 点起 `PATCH` / `cancel` 返回 `ORDER_LOCKED`；订单日之前代点 / 代为修改 / 代为取消要求 `adminOverride.reason`；订单日及之后任何代操作均被拒绝。
5. 菜品类型多选、餐次多选、停用类型和停用菜品规则正确；菜品通过 `imageId` 引用家庭图片库，引用计数随增删正确变化。
6. 订单快照不会被菜品重命名、停用、类型变化或图片库延迟删除污染。
7. 订单生命周期事件（提交、修改、取消、订单日 0 点锁定、用餐结果）通过 `order_status_logs.event` 记录，事务内同时生成通知和审计。
8. 订单被标记 `EATEN` 后点餐人可创建评价；24 小时内可更新，过期不能更新；管理员不点餐无评价权限。
9. 跨家庭资源访问不泄露资源存在性；菜品 `imageId` 跨家庭访问返回 `NOT_FOUND`。
10. 备份恢复后数据和迁移版本一致；菜品图片引用计数在恢复后保持准确。

## 7. 推荐提交拆分

每个提交保持单一职责，推荐顺序：

1. `chore(backend): bootstrap express typescript config`
2. `feat(db): add sqlite schema and migrations (members + dish_images + orders.locked/mealResult)`
3. `feat(auth): add setup join and sessions`
4. `feat(family): add member list and menu edit permission API`
5. `feat(dish-types): add custom dish type management (can_edit_menu aware)`
6. `feat(dishes): add fixed dish pool APIs (imageId reference)`
7. `feat(dish-images): add family image library upload query delete`
8. `feat(orders): add order creation snapshots and idempotency`
9. `feat(orders): add order date lock and meal result API`
10. `feat(order-state): add order status logs and order day lock scheduler`
11. `feat(notifications): add event and scheduled reminders (order-locked, meal-result-pending)`
12. `feat(reviews): add meal reviews (EATEN required) and dashboard`
13. `docs(api): generate openapi contract`
14. `test(backend): complete unit repository and api coverage`
15. `chore(deploy): add docker backup restore and release checks`

## 8. 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| SQLite 写冲突 | 订单或状态更新失败 | WAL、busy timeout、短事务、version + `locked=0` 写保护和重试提示 |
| 日期跨日/时区错误 | 错误开放或关闭点餐 | 所有业务日期由服务器计算；订单日 0 点锁定由定时任务原子置位；统一时区单测覆盖夏令时无关场景 |
| 菜品编辑污染历史订单 | 历史数据不可追溯 | 下单时完整快照（不含 `serving`），禁止订单展示回查当前菜品名称；图片库清理任务不删除仍在订单快照中引用的图片 |
| 重复提醒 | 用户收到大量重复消息 | 确定性 dedupe key（`order-locked:*`、`meal-result-pending:*` 等）+ 唯一约束 + 任务幂等 |
| 图片恶意文件 | 服务器安全风险 | Sharp 解码后才落盘，限制格式、大小、目录和响应头；`reference_count` 保护 ≥ 0 |
| 菜单编辑权限误授权 | 家庭成员越权维护菜品 | 权限变更必须 admin 调用并写审计；菜品/类型/图片库写接口在 Service 层校验 `can_edit_menu`；定期审计 `MEMBER_MENU_EDIT_GRANTED/REVOKED` |
| 订单日锁定延迟 | 锁定未生效期间订单仍可改 | 订单日 0 点扫描每分钟执行；写接口在 `version` 校验时同时检查 `locked` 字段预读；批量测试覆盖 23:59 / 00:00 边界 |
| 迁移失败导致半可用 | 数据或服务异常 | 发布前迁移演练，ready 检查版本，失败时拒绝业务流量；`members`/`dish_images`/`orders` 模型变更提供兼容脚本 |
| 私有服务器暴露数据 | 隐私泄露 | HTTPS、同源写保护、目录隔离、非 root、日志脱敏、备份权限控制 |

## 9. 后端完成定义

- `backend/spec.md`（v1.4）中的 MVP API 全部实现并纳入 OpenAPI，含 `/dish-images`、`/family/members`、`/family/members/:id/menu-edit`、`/orders/:id/meal-result` 等新增路由。
- 所有输入经过 Zod 校验，所有路由经过角色、`can_edit_menu` 和家庭边界校验。
- 空库迁移、单 ADMIN 唯一约束、订单唯一约束、类型关联、`dish_images.reference_count`、`order_items` 无 `serving`、`orders` 无 `cutoffAt` 字段测试通过。
- 家庭成员提交即 `PLACED`，订单日 0 点起 `locked=true`；任何写接口对锁定订单返回 `ORDER_LOCKED`；状态机不存在 `SERVED` / `COMPLETED` / `CHANGE_REQUIRED` 旁路。
- 评价、提醒、审计、备份和恢复均有自动化测试或演练记录；评价前置条件为 `mealResult=EATEN`。
- 生产部署通过 HTTPS 直连，不依赖 VPN，不暴露数据库、备份和原图目录。
- CI 中 typecheck、lint、单元测试、数据库测试、API 集成测试和 OpenAPI 检查全部通过。
