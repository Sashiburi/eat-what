# 今天吃什么 - 后端 SDD / 技术规格

文档版本：v1.3  
技术范围：Node.js + TypeScript + SQLite REST API  
上游文档：[PRD-今天吃什么.md](../PRD-今天吃什么.md)  
前端契约：[frontend/spec.md](../frontend/spec.md)  
状态：SDD 设计基线，可进入实施

> 本文按 Software Design Document（SDD）流程组织：先锁定需求与约束，再确定架构和领域不变量，随后冻结 API/数据契约，最后由实施计划和测试门禁验证。本文是后端实现的设计基线；实现代码、OpenAPI 生成物和迁移文件不得绕过本文单独改变业务语义。

## SDD-0. 设计基线

### SDD-0.1 目标与边界

后端服务采用单进程、单家庭、SQLite 私有部署模型，服务 React H5。系统只服务一名管理员和一名孕妇；菜品属于长期固定菜品池，订单只记录日期与餐次，不存在按日期发布菜单的领域对象。

核心闭环：

```text
管理员维护菜品池 → 孕妇按日期/餐次/类型选菜 → 提交即已下单
        → 管理员已出餐 → 管理员已完成 → 孕妇提交实际用餐评价
```

### SDD-0.2 需求基线

| ID | 需求 | 验收结果 |
| --- | --- | --- |
| FR-AUTH-01 | 管理员使用部署令牌初始化家庭，孕妇使用 6 位邀请码 + 昵称加入 | 初始化只能成功一次；家庭最多一个有效管理员和一个有效孕妇 |
| FR-AUTH-02 | 使用 HttpOnly 会话 Cookie 访问后续 API | token 不落库明文、不进入前端存储和日志 |
| FR-DISH-01 | 管理员维护长期固定菜品池 | 新增/编辑/启停后立即影响后续查询，不按日期复制 |
| FR-DISH-02 | 菜品可多选适用餐次 | 每道菜至少适用早餐、午餐、晚餐之一 |
| FR-DISH-03 | 菜品可多选家庭自定义类型 | 每道菜至少关联一个有效类型；类型支持排序和启停 |
| FR-ORDER-01 | 孕妇按服务端今天起共 4 个自然日点餐 | 越界、截止后写入被拒绝；管理员可带原因代操作 |
| FR-ORDER-02 | 每个日期 + 餐次最多一笔订单，孕妇提交即成立 | 创建状态固定为 `SUBMITTED`，幂等重试不重复建单 |
| FR-ORDER-03 | 管理员推进订单状态 | 只允许合法状态流转，记录操作人、时间、原因 |
| FR-ORDER-04 | 订单保留下单时快照 | 后续菜品或类型修改不改变历史订单展示 |
| FR-REVIEW-01 | 记录实际用餐评价 | 仅所属孕妇在订单完成后创建，24 小时内可更新 |
| FR-NOTIFY-01 | 支持站内提醒 | 事件和定时提醒可去重、可读、可关闭 |
| FR-OPS-01 | 支持私有服务器运行和恢复 | HTTPS 直连、健康检查、备份恢复通过演练 |

### SDD-0.3 非功能基线

| ID | 约束 | 设计响应 |
| --- | --- | --- |
| NFR-SEC-01 | 私有家庭数据不可跨家庭读取 | 所有资源查询绑定 `familyId`，跨家庭统一 404 |
| NFR-SEC-02 | 写请求防跨站和防暴力尝试 | Origin 校验、Helmet、分路由限流 |
| NFR-DATA-01 | 关键写操作不可部分成功 | SQLite 事务覆盖订单、快照、日志、提醒、审计 |
| NFR-DATA-02 | 并发修改不能静默覆盖 | 唯一约束 + `version` 乐观锁 + 幂等键 |
| NFR-TIME-01 | 日期语义稳定 | 服务端计算 `Asia/Shanghai` 业务日期，数据库时间存 UTC |
| NFR-OBS-01 | 可定位请求但不泄露隐私 | requestId、结构化日志、敏感字段脱敏 |
| NFR-DEPLOY-01 | 单机可维护 | Docker Compose、持久化数据卷、在线备份、优雅退出 |

### SDD-0.4 架构决策记录

| ADR | 决策 | 原因 | 影响 |
| --- | --- | --- | --- |
| ADR-001 | Express 5 + TypeScript strict | 与前端技术栈和 REST 需求匹配 | Route/Service/Repository 分层，禁止隐式 `any` |
| ADR-002 | better-sqlite3 + Drizzle migration | 单机低并发、事务清晰、类型安全 | 单进程共享连接，不支持多实例横向扩展 |
| ADR-003 | opaque session + HMAC digest | 不把邀请码或会话 token 当业务 API token | 需要会话表、撤销、滑动续期和绝对过期 |
| ADR-004 | 固定菜品池，不建日期菜单表 | 菜品长期复用，日期只属于订单 | `mealType` 是菜品筛选条件，订单持有日期/餐次 |
| ADR-005 | 订单项保存完整快照 | 保证历史订单和评价可追溯 | 菜品编辑不回写历史订单 |
| ADR-006 | 事件提醒写入事务，定时提醒单进程执行 | 当前规模不需要消息队列 | 通过 dedupe key 保证重启幂等，多实例时需重新设计 |
| ADR-007 | 图片仅私有本地处理 | 不依赖外部对象存储，降低家庭部署复杂度 | Sharp 转 WebP，严格隔离上传/数据库/备份目录 |

### SDD-0.5 领域不变量

以下规则优先级高于页面行为和普通 CRUD：

1. 家庭只能有一个有效 `ADMIN` 和一个有效 `DINER`。
2. `familyId` 是所有业务资源的隔离边界；不存在跨家庭引用。
3. 菜品的 `applicableMeals` 和 `dishTypeIds` 都必须非空；订单只能引用当前家庭、启用且适用餐次的菜品。
4. `(familyId, orderDate, mealType)` 唯一；取消后复用原订单，不创建同餐次第二笔订单。
5. 订单状态只能通过显式状态机改变；`COMPLETED` 后订单内容不可编辑。
6. 订单快照、状态日志、站内提醒和审计记录必须与关键业务写操作保持事务一致。
7. 孕妇的截止时间、可点日期和评价窗口均由服务端时间判断。
8. 任何管理员 override、状态回退、截止后修改或取消都必须有原因。

### SDD-0.6 设计追踪矩阵

| 需求 | 设计章节 | 实施计划 | 主要验证 |
| --- | --- | --- | --- |
| FR-AUTH-01/02 | 6、11.1-11.3、15 | Phase 2 | 初始化、邀请码、Cookie、权限集成测试 |
| FR-DISH-01/02/03 | 8.3、11.5-11.8、13 | Phase 3-4 | 餐次/类型筛选、版本、上传安全测试 |
| FR-ORDER-01/02/04 | 8.5、9、10、11.9 | Phase 5 | 截止、幂等、唯一约束、快照测试 |
| FR-ORDER-03 | 9、12、14 | Phase 6 | 状态机、日志、提醒、审计测试 |
| FR-REVIEW-01 | 8.6、10.4、11.11 | Phase 7 | 权限、完成状态、24 小时窗口测试 |
| FR-NOTIFY-01 | 8.7、14、11.12 | Phase 6-7 | 去重、已读、任务重启测试 |
| FR-OPS-01 | 4、13、17、18 | Phase 0、4、9 | ready、备份恢复、部署演练 |

### SDD-0.7 变更流程

任何影响接口、数据表、状态机、权限、时间语义或隐私边界的改动，必须按以下顺序完成：

1. 在本文增加或修改需求/非功能需求 ID，并记录影响的 ADR 或新增 ADR。
2. 更新 API、领域不变量、数据库和追踪矩阵；不可只改实现代码。
3. 更新 `backend/plan.md` 对应阶段、测试场景和完成定义。
4. 重新生成 OpenAPI 和前端类型，执行受影响测试及完整质量门禁。
5. 在提交信息或变更记录中说明兼容性、迁移策略和回滚方式。

## 1. 目标与边界

后端为单家庭私有部署提供鉴权、固定菜品池、订单、状态流转、站内提醒、评价、图片存储和备份能力。每个家庭只有一名有效管理员和一名有效孕妇。

MVP 不包含：过敏/医疗数据、套餐、多人点餐、浏览器推送、外部对象存储、支付、第三方登录和多实例水平扩容。

## 2. 技术选型

| 类别 | 选型 | 说明 |
| --- | --- | --- |
| 运行时 | Node.js 22 LTS 或更高 LTS | 生产环境固定 LTS 版本 |
| 语言 | TypeScript 5，strict | 禁止业务层使用隐式 `any` |
| Web 框架 | Express 5 | REST API 和静态资源入口 |
| 数据库 | SQLite 3 | 单机私有部署，WAL 模式 |
| SQLite 驱动 | better-sqlite3 | 事务清晰，适合低并发单机服务 |
| ORM/迁移 | Drizzle ORM + drizzle-kit | 类型安全查询和版本化迁移 |
| 校验 | Zod | 请求、配置和领域 DTO 校验 |
| 日志 | Pino + pino-http | 结构化日志和 requestId |
| 安全中间件 | Helmet + express-rate-limit | 安全响应头和限流 |
| 图片处理 | Multer + Sharp | 上传、格式校验、压缩和 WebP 转换 |
| API 文档 | OpenAPI 3.1 + openapi-typescript | 生成前端 API 类型 |
| 测试 | Vitest + Supertest | 单元、数据库和 API 集成测试 |

不引入 Redis、消息队列或独立数据库服务。当前产品规模下，SQLite 事务、唯一约束和单进程定时任务足够；如未来改为多实例部署，必须重新设计任务锁和数据库层。

## 3. 工程结构

```text
backend/
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── config/
│   │   └── env.ts
│   ├── db/
│   │   ├── client.ts
│   │   ├── schema.ts
│   │   ├── migrations/
│   │   └── seed.ts
│   ├── middleware/
│   │   ├── auth.ts
│   │   ├── errorHandler.ts
│   │   ├── originGuard.ts
│   │   ├── rateLimit.ts
│   │   └── requestId.ts
│   ├── modules/
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── dishes/
│   │   ├── dishTypes/
│   │   ├── families/
│   │   ├── notifications/
│   │   ├── orders/
│   │   ├── reviews/
│   │   ├── settings/
│   │   └── uploads/
│   ├── jobs/
│   │   ├── reminderJob.ts
│   │   ├── backupJob.ts
│   │   └── uploadCleanupJob.ts
│   ├── lib/
│   │   ├── errors.ts
│   │   ├── ids.ts
│   │   ├── time.ts
│   │   └── transaction.ts
│   └── openapi/
│       └── document.ts
├── data/
│   ├── db/
│   ├── uploads/
│   └── backups/
├── tests/
├── .env.example
├── Dockerfile
├── drizzle.config.ts
├── package.json
└── tsconfig.json
```

每个模块包含 `route.ts`、`schema.ts`、`service.ts`、`repository.ts`。`dishes/` 负责固定菜品池及菜品关联，`dishTypes/` 负责家庭自定义类型库；不设置按日期菜单模块或菜单表。Route 只处理 HTTP；业务规则放 Service；SQL 放 Repository。禁止在 Route 中直接访问数据库。

## 4. 环境配置

```dotenv
NODE_ENV=production
PORT=3000
TZ=Asia/Shanghai
PUBLIC_BASE_URL=https://eat.example.com
DATABASE_PATH=/app/data/db/eat-what.sqlite
UPLOAD_DIR=/app/data/uploads
BACKUP_DIR=/app/data/backups
SETUP_TOKEN=replace-with-long-random-secret
SESSION_SECRET=replace-with-32-byte-random-secret
INVITE_HMAC_SECRET=replace-with-another-random-secret
SESSION_TTL_DAYS=30
TRUST_PROXY=1
LOG_LEVEL=info
```

- 配置启动时用 Zod 校验，缺失关键密钥时拒绝启动。
- `SETUP_TOKEN` 至少 24 个随机字符，只用于管理员首次初始化和会话恢复。
- `SESSION_SECRET`、`INVITE_HMAC_SECRET` 不得相同。
- 生产环境 `PUBLIC_BASE_URL` 必须是 HTTPS。
- 敏感配置不得写入日志、数据库备份或前端构建产物。

## 5. 时间、ID 与通用约定

- 业务时区固定为 `Asia/Shanghai`。
- 数据库存储时间戳使用 UTC ISO 8601 文本；业务日期使用 `YYYY-MM-DD`。
- “今天”由服务器计算，并在 `GET /system/status` 返回，客户端时间不作为最终依据。
- ID 使用 ULID 字符串，便于排序且不暴露自增数量。
- API 前缀固定 `/api/v1`。
- JSON 字段名使用 camelCase；数据库字段使用 snake_case。
- 写请求正文上限 256KB；图片走独立上传接口。

“今天及未来 3 天”定义为从服务端今天起共 4 个自然日，例如今天为 9 月 1 日时，可操作 9 月 1-4 日。

## 6. 鉴权与会话

### 6.1 管理员初始化

数据库中不存在家庭时，`GET /system/status` 返回 `setupRequired: true`。管理员调用 `POST /setup`，请求头携带 `X-Setup-Token`，正文提供家庭名称和管理员昵称。

初始化在一个事务中完成：

1. 再次确认系统未初始化。
2. 创建家庭、管理员成员和三个餐次默认配置。
3. 生成 6 位孕妇邀请码，接口仅本次返回明文。
4. 创建管理员会话并写 Cookie。
5. 写入审计日志。

重复初始化返回 409 `SYSTEM_ALREADY_INITIALIZED`。管理员会话丢失后，可以通过 `POST /auth/admin/access` 恢复会话：`SETUP_TOKEN` 放在 `X-Setup-Token` 请求头，正文只提交管理员昵称。该机制是私有部署保护措施，不属于手机号、密码账号或第三方登录。

### 6.2 孕妇加入

`POST /auth/join` 接收 6 位邀请码和昵称。验证通过后：

- 家庭不存在有效孕妇：创建 `diner` 成员和会话。
- 已存在相同昵称的有效孕妇：视为同一成员重新登录，创建新会话。
- 已存在不同昵称的有效孕妇：返回 409 `DINER_ALREADY_BOUND`，不能创建第二名孕妇。

邀请码只用于加入/重新登录，不作为后续 API token。

### 6.3 邀请码存储

- 字符集为大写字母和数字，排除 `0/O/1/I` 等易混淆字符。
- 数据库只保存 `HMAC-SHA256(INVITE_HMAC_SECRET, normalizedCode)`。
- 设置页只显示掩码；管理员重新生成时新邀请码明文只返回一次，旧邀请码立即失效。
- 验证采用固定时间比较。

### 6.4 会话 Cookie

Cookie 名称：`eat_session`。

- 内容为 32 字节随机 opaque token；数据库保存 HMAC 摘要，不保存明文。
- 属性：`HttpOnly`、`Secure`（生产）、`SameSite=Strict`、`Path=/`、30 天过期。
- 每次有效访问可滑动续期，但单会话最长 90 天，之后必须重新验证。
- 退出登录删除当前会话；重新生成邀请码不删除管理员会话。
- 修改类请求必须通过同源 `Origin` 校验，生产环境拒绝跨域写请求。

### 6.5 权限矩阵

| 能力 | `diner` | `admin` |
| --- | --- | --- |
| 查看固定菜品池 | 是 | 是 |
| 创建/编辑未截止订单 | 自己 | 可代操作 |
| 截止后点菜或修改 | 否 | 是，必须原因 |
| 推进出餐状态 | 否 | 是 |
| 提交评价 | 自己 | 否，只读 |
| 管理菜品池/设置 | 否 | 是 |
| 查看站内提醒 | 自己 | 自己 |

## 7. API 通用协议

### 7.1 成功响应

```json
{
  "data": {},
  "meta": {
    "requestId": "01J..."
  }
}
```

列表响应可在 `meta` 增加 `page`、`pageSize`、`total`。

### 7.2 错误响应

```json
{
  "error": {
    "code": "ORDER_VERSION_CONFLICT",
    "message": "订单已被更新，请刷新后重试",
    "requestId": "01J...",
    "details": {
      "currentVersion": 3
    }
  }
}
```

错误处理中间件统一转换错误，生产环境不返回堆栈、SQL、绝对文件路径或密钥。

### 7.3 主要错误码

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 参数格式错误 |
| 401 | `UNAUTHENTICATED` | 无会话或会话过期 |
| 403 | `FORBIDDEN` | 角色无权限 |
| 403 | `ORIGIN_NOT_ALLOWED` | 写请求来源不合法 |
| 404 | `NOT_FOUND` | 资源不存在或不属于当前家庭 |
| 409 | `SYSTEM_ALREADY_INITIALIZED` | 重复初始化 |
| 409 | `DINER_ALREADY_BOUND` | 家庭已有另一名孕妇 |
| 409 | `ORDER_ALREADY_EXISTS` | 餐次已有订单 |
| 409 | `ORDER_VERSION_CONFLICT` | 乐观锁版本冲突 |
| 409 | `RESOURCE_VERSION_CONFLICT` | 菜品或家庭设置版本冲突 |
| 409 | `DISH_TYPE_NAME_EXISTS` | 当前家庭中菜品类型名称重复 |
| 409 | `IDEMPOTENCY_KEY_REUSED` | 同一幂等键对应了不同请求 |
| 422 | `DATE_OUT_OF_RANGE` | 超出今天及未来 3 天 |
| 422 | `CUTOFF_PASSED` | 孕妇在截止后写订单 |
| 422 | `INVALID_STATUS_TRANSITION` | 状态流转非法 |
| 422 | `DISH_NOT_AVAILABLE` | 菜品停用或不适用当前餐次 |
| 422 | `DISH_TYPE_NOT_AVAILABLE` | 菜品类型停用、不属于当前家庭或不满足筛选条件 |
| 422 | `REVIEW_NOT_ALLOWED` | 订单未完成或超出编辑窗口 |
| 429 | `RATE_LIMITED` | 登录/接口限流 |

## 8. API 清单

### 8.1 系统与鉴权

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/system/status` | 公开 | 初始化状态、服务端日期、时区、版本 |
| POST | `/setup` | Setup Token | 首次创建家庭和管理员 |
| POST | `/auth/join` | 公开限流 | 邀请码 + 昵称加入/登录 |
| POST | `/auth/admin/access` | Setup Token 限流 | 管理员恢复会话 |
| GET | `/auth/me` | 已登录 | 当前成员、家庭和权限 |
| POST | `/auth/logout` | 已登录 | 删除当前会话 |

`GET /system/status` 示例：

```json
{
  "data": {
    "setupRequired": false,
    "serverDate": "2026-09-01",
    "serverTime": "2026-09-01T03:20:00.000Z",
    "timezone": "Asia/Shanghai",
    "apiVersion": "1"
  },
  "meta": { "requestId": "01J..." }
}
```

### 8.2 家庭、偏好与设置

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/family` | 已登录 | 家庭名称、成员摘要、餐次设置 |
| PATCH | `/family` | admin | 修改家庭名称 |
| POST | `/family/invite/rotate` | admin | 生成新邀请码，仅本次返回明文 |
| GET | `/preferences` | diner | 获取本人偏好 |
| PATCH | `/preferences` | diner | 修改口味和常用备注 |
| PUT | `/settings/meals/:mealType` | admin | 修改截止和提醒时间 |
| PATCH | `/settings/notifications` | 已登录 | 修改站内提醒开关 |

偏好中禁止出现 `allergy`、`allergen`、疾病和诊断字段；未知字段由 Zod `.strict()` 拒绝。

### 8.3 图片与菜品池

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/uploads/images` | admin | 上传并处理菜品图片 |
| GET | `/dish-types` | 已登录 | 查询家庭菜品类型；孕妇按当前餐次仅取有可选菜品的启用类型 |
| POST | `/dish-types` | admin | 新建家庭自定义菜品类型 |
| PATCH | `/dish-types/:dishTypeId` | admin | 重命名或排序，要求 version |
| POST | `/dish-types/:dishTypeId/deactivate` | admin | 停用类型并从孕妇端左侧导航隐藏，要求 version |
| POST | `/dish-types/:dishTypeId/activate` | admin | 恢复启用类型，要求 version |
| GET | `/dishes` | 已登录 | 查询固定菜品池；孕妇只返回启用且适用当前餐次的菜品 |
| POST | `/dishes` | admin | 新增菜品，保存后立即进入固定菜品池 |
| GET | `/dishes/:dishId` | 已登录 | 菜品详情 |
| PATCH | `/dishes/:dishId` | admin | 编辑菜品，要求 version |
| POST | `/dishes/:dishId/duplicate` | admin | 复制菜品 |
| POST | `/dishes/:dishId/deactivate` | admin | 停用菜品并立即从孕妇端菜品池隐藏 |
| POST | `/dishes/:dishId/activate` | admin | 恢复启用菜品，按适用餐次立即回到固定菜品池 |
| PATCH | `/dishes/batch` | admin | P1 批量编辑状态、排序、推荐、餐次类别和菜品类型 |

图片上传响应：

```json
{
  "data": {
    "uploadId": "01J...",
    "url": "/uploads/dishes/2026/09/01J....webp",
    "width": 1200,
    "height": 900,
    "size": 184233
  },
  "meta": { "requestId": "01J..." }
}
```

菜品池查询参数：

```text
GET /dishes?mealType=lunch&dishTypeId=&keyword=&tasteTag=&nutritionTag=&maxPrepMinutes=&includeInactive=false
```

- 孕妇查询时 `mealType` 必填，取 `breakfast`、`lunch`、`dinner`；管理员查询时可省略，省略则返回完整菜品池。
- 孕妇端强制 `includeInactive=false`，管理员可传 `true` 查看停用菜品。
- `mealType` 只用于筛选必填的 `applicableMeals`；菜品池与订单日期无关。
- `dishTypeId` 可选且仅允许一个。传入后以关联表筛选菜品；孕妇只能传当前家庭启用类型，类型不存在、停用或当前餐次无可选菜品时返回 `DISH_TYPE_NOT_AVAILABLE`。
- `maxPrepMinutes` 为可选正整数，筛选 `prep_minutes` 不超过该值的菜品。
- 列表默认按 `recommended DESC, displayOrder ASC, createdAt DESC` 排序。
- 菜品新增或编辑后立即对下一次查询生效，不需要发布或按日期维护。

菜品类型查询参数：

```text
GET /dish-types?mealType=lunch&includeInactive=false
```

- 孕妇查询时 `mealType` 必填，服务端仅返回当前家庭启用、且至少关联一道启用并适用该餐次的菜品类型，返回 `availableDishCount`。
- 管理员可省略 `mealType` 查询完整类型库，并可传 `includeInactive=true` 查看停用类型。
- 类型按 `displayOrder ASC, name COLLATE NOCASE ASC` 排序；前端固定展示的“全部”不是数据库类型，也不由接口返回。
- 菜品写入请求包含 `applicableMeals` 和 `dishTypeIds`：前者为 `breakfast`、`lunch`、`dinner` 的去重非空数组，后者为去重非空数组，且每个类型必须属于当前家庭并为 `ACTIVE`。
- 类型新建请求仅包含 `name`（1-20 字，标准化后家庭内不重复）；重命名、排序、启用和停用均使用乐观锁。类型不提供物理删除接口。

菜品接口只接受上述私有上传 URL；外部 `http://` 或 `https://` 图片地址返回校验错误。

### 8.4 首页和工作台

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/dashboard?date=YYYY-MM-DD` | 已登录 | 按角色返回三餐、订单和待办摘要 |

孕妇响应的每个餐次包含 `availableDishCount`、`cutoffAt` 和 `order`。没有订单时 `order` 为 `null`，不创建“待点餐”数据库记录；菜品明细由 `/dishes?mealType=...` 获取。管理员响应额外包含待处理数量和排序后的待办。

### 8.5 订单

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/orders` | 已登录 | 按日期、餐次、状态、关键词分页查询 |
| POST | `/orders` | diner/admin | 创建订单；admin 可代点 |
| GET | `/orders/:orderId` | 已登录 | 订单、快照、状态日志和评价 |
| PATCH | `/orders/:orderId` | diner/admin | 修改菜品、份量、选项、备注 |
| POST | `/orders/:orderId/cancel` | diner/admin | 取消订单 |
| POST | `/orders/:orderId/status` | admin | 推进、回退或发起改菜 |
| PATCH | `/orders/batch/status` | admin | P1 批量更新订单状态并返回逐笔结果 |

创建订单请求：

```json
{
  "date": "2026-09-02",
  "mealType": "lunch",
  "expectedAt": "2026-09-02T04:00:00.000Z",
  "note": "少油，不放香菜",
  "items": [
    {
      "dishId": "01J...",
      "quantity": 1,
      "serving": 1,
      "selectedOptionIds": ["no-coriander"]
    }
  ],
  "adminOverride": null
}
```

管理员代点时：

```json
{
  "date": "2026-09-02",
  "mealType": "lunch",
  "note": "",
  "items": [{ "dishId": "01J...", "quantity": 1, "serving": 1, "selectedOptionIds": [] }],
  "adminOverride": { "reason": "孕妇临时联系补点" }
}
```

创建订单必须包含 `Idempotency-Key` 请求头。成功状态固定为 `SUBMITTED`。

更新订单请求必须包含 `version`；后端更新使用 `WHERE id = ? AND version = ?`，影响行数为 0 时返回 409。

菜品 `PATCH`、`activate`、`deactivate` 和 `/dishes/batch` 请求必须提交当前 `version`；批量请求按菜品逐笔校验版本，全部成功才提交事务，任一冲突返回 `RESOURCE_VERSION_CONFLICT` 且不改变任何菜品。

状态更新请求：

```json
{
  "targetStatus": "SERVED",
  "reason": "餐食已准备完成",
  "version": 3
}
```

批量状态更新请求：

```json
{
  "orderIds": ["01J...", "01K..."],
  "targetStatus": "SERVED",
  "reason": "同一餐次已全部出餐"
}
```

批量接口返回每个订单的成功或失败原因；请求整体使用事务，失败订单不得被静默跳过。

### 8.6 评价

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/orders/:orderId/review` | 已登录 | 获取评价 |
| PUT | `/orders/:orderId/review` | diner | 创建或在 24 小时内更新评价 |
| GET | `/admin/reviews/summary` | admin | 菜品评价汇总 |

`PUT /orders/:orderId/review` 请求：

```json
{
  "tasteScore": 5,
  "satiety": "JUST_RIGHT",
  "eatAgain": true,
  "comment": "味道刚好，下次也想吃"
}
```

### 8.7 站内提醒

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/notifications?unreadOnly=false` | 已登录 | 获取当前成员提醒 |
| POST | `/notifications/:id/read` | 当前接收人 | 标记已读 |
| POST | `/notifications/read-all` | 已登录 | 全部已读 |

提醒 `type` 固定为 `DISH_POOL_UPDATED`、`ORDER_SUBMITTED`、`ORDER_STATUS_CHANGED`、`CHANGE_REQUIRED`、`ORDER_CANCELLED`、`ORDER_MODIFIED`、`MISSING_ORDER`、`SERVED_OVERDUE`；`entity_type` 固定为 `DISH`、`DISH_TYPE`、`ORDER`、`MEAL`。菜品池变更提醒的 `entity_id` 为菜品或菜品类型 ID，未点餐提醒的 `entity_id` 为 `null`。

不实现 Web Push、Service Worker Push、短信或微信通知接口。

## 9. 订单状态机

真实订单状态：

```text
SUBMITTED -> SERVED -> COMPLETED
    |           |
    |           +-> SUBMITTED        管理员纠正，必须原因
    +-> CHANGE_REQUIRED -> SUBMITTED  重新点菜
    +-> CANCELLED

CANCELLED -> SUBMITTED                仅管理员恢复，必须原因
```

规则：

- `SUBMITTED`：孕妇提交即成立，不需要管理员确认。
- `SERVED`：仅管理员可设置。
- `COMPLETED`：仅管理员可设置；完成后订单内容不可修改。
- `CHANGE_REQUIRED`：仅管理员发起且原因必填；孕妇提交新菜品后回到 `SUBMITTED`。
- `CANCELLED`：孕妇仅能在未截止且为 `SUBMITTED` 时取消；管理员可在未完成状态取消。
- 所有回退、管理员代点、截止后修改和取消必须填写 1-200 字原因。
- 每次状态变化必须在同一事务内更新订单、插入状态日志、插入站内提醒和审计日志。
- 不自动把 `SERVED` 改为 `COMPLETED`；超过 6 小时只生成管理员站内提醒。

## 10. 业务校验

### 10.1 日期与截止

- 孕妇只能在服务器今天至今天 +3 天创建或修改订单。
- 孕妇在 `cutoffAt` 后创建、修改或取消返回 `CUTOFF_PASSED`。
- 管理员在相同日期范围内可以代点或截止后修改；任何管理员代点以及截止后修改都要求 `adminOverride.reason` 必填。
- 管理员可以为历史未完成订单推进状态，但不能修改订单中的菜品快照。

默认截止时间：早餐 07:30、午餐 10:30、晚餐 16:30，按 `Asia/Shanghai` 生成对应 UTC 时间戳。

### 10.2 菜品池与订单

- 订单菜品必须处于 `ACTIVE`、属于当前家庭，并且适用于订单餐次；不要求存在按日期关联的记录。
- 数量为 1-5；份量仅允许 1 或 2。
- 选项必须来自菜品当前可选项。
- 每笔订单至少一个、最多 20 个订单项。
- 备注最多 100 字，所有文本去除首尾空格并按纯文本保存。

### 10.3 快照

创建/修改订单时为每个订单项保存不可变快照：菜品名称、图片 URL、描述、食材、口味标签、营养标签、份量、数量和已选选项。之后编辑菜品不会改变已完成订单展示。

`CHANGE_REQUIRED` 后重新点菜会生成新的订单项快照，旧内容写入审计日志的变更摘要，不保留可直接展示的健康或敏感字段。

### 10.4 评价

- 仅订单所属孕妇可以评价。
- 订单必须为 `COMPLETED`。
- 同一订单唯一一条评价，`PUT` 幂等创建/更新。
- `tasteScore` 为 1-5；`satiety` 为固定枚举；`comment` 最多 100 字。
- 首次提交后 24 小时内允许更新，按服务端时间判断；管理员只读。

## 11. SQLite 数据模型

所有表包含 `created_at`；可变实体同时包含 `updated_at`。删除默认使用状态字段或 `deleted_at`，有业务引用的数据不得物理删除。

### 11.1 `families`

| 字段 | 类型/约束 |
| --- | --- |
| `id` | TEXT PK |
| `name` | TEXT NOT NULL, 1-30 |
| `invite_code_digest` | TEXT NOT NULL UNIQUE |
| `timezone` | TEXT NOT NULL DEFAULT `Asia/Shanghai` |
| `version` | INTEGER NOT NULL DEFAULT 1 |

### 11.2 `members`

| 字段 | 类型/约束 |
| --- | --- |
| `id` | TEXT PK |
| `family_id` | TEXT FK families |
| `nickname` | TEXT NOT NULL, 1-20 |
| `role` | TEXT CHECK `ADMIN`,`DINER` |
| `preferences_json` | TEXT NOT NULL DEFAULT `{}` |
| `notification_settings_json` | TEXT NOT NULL DEFAULT `{}` |
| `active` | INTEGER NOT NULL CHECK 0/1 |

建立两个 partial unique index，分别保证每个家庭只有一个 `active=1 AND role='ADMIN'` 和一个 `active=1 AND role='DINER'`。

### 11.3 `sessions`

`id`、`member_id`、`token_digest UNIQUE`、`expires_at`、`absolute_expires_at`、`last_seen_at`、`revoked_at`。定时清理过期会话。

### 11.4 `meal_settings`

`id`、`family_id`、`meal_type`、`cutoff_time`、`reminder_times_json`、`version`；唯一键 `(family_id, meal_type)`。

### 11.5 `dishes`

`id`、`family_id`、`name`、`image_url`、`description`、`ingredients_json`、`taste_tags_json`、`nutrition_tags_json`、`applicable_meals_json`、`default_serving`、`serving_note`、`options_json`、`prep_minutes`、`display_order`、`recommended`、`status`、`admin_note`、`version`。

`applicable_meals_json` 是去重且非空的 `breakfast`、`lunch`、`dinner` 数组。Zod 在写入时校验其非空和枚举值；查询指定 `mealType` 时，只返回启用且适用该餐次的菜品。`display_order` 和 `recommended` 只属于固定菜品池，不随日期变化。

### 11.6 `dish_types`

`id`、`family_id`、`name`、`display_order`、`status`、`version`、`created_at`、`updated_at`。

建立唯一索引 `(family_id, name COLLATE NOCASE)`；`status` 仅允许 `ACTIVE`、`INACTIVE`。类型名称写入前执行 Unicode 规范化和首尾空白移除，空字符串拒绝。类型停用不删除关联记录；孕妇端不展示停用类型，管理端仍可查看和恢复。

### 11.7 `dish_type_assignments`

`dish_id`、`dish_type_id`、`created_at`；复合主键 `(dish_id, dish_type_id)`，两个字段均为外键。分别建立 `(dish_type_id, dish_id)` 和 `(dish_id, dish_type_id)` 索引，支撑左侧类型导航的菜品计数与筛选。

创建或更新菜品时，在同一事务内替换该菜的关联记录，并校验至少关联一个当前家庭的启用类型。菜品详情和列表将关联类型以 `{ id, name }[]` 返回；管理员查看停用菜品时保留其停用类型，孕妇端只展示启用类型名称。

不定义任何过敏、疾病或医疗字段。

### 11.8 `uploads`

`id`、`family_id`、`relative_path UNIQUE`、`mime_type`、`size_bytes`、`width`、`height`、`referenced`。未引用且创建超过 24 小时的上传文件可由清理任务删除。

### 11.9 `orders` 与 `order_items`

`orders`：`id`、`family_id`、`member_id`、`order_date`、`meal_type`、`status`、`note`、`expected_at`、`version`、`submitted_at`、`completed_at`、`cancelled_at`。

唯一键 `(family_id, order_date, meal_type)`。取消后重新点菜复用原订单并递增版本，不创建第二笔同餐订单。

`order_items`：`id`、`order_id`、`dish_id`（可空，保留历史）、`quantity`、`serving`、`selected_options_json`、`snapshot_json`、`display_order`。`snapshot_json` 必须保存下单时的菜品名称、图片、食材、餐次类别、`dishTypes: [{ id, name }]`、标签、份量、数量和选项；后续重命名、停用类型或修改菜品均不得回写快照。

### 11.10 `order_status_logs`

`id`、`order_id`、`actor_member_id`、`from_status`（创建时可空）、`to_status`、`reason`、`created_at`。按 `(order_id, created_at)` 建索引。

### 11.11 `meal_reviews`

`id`、`order_id UNIQUE`、`member_id`、`taste_score`、`satiety`、`eat_again`、`comment`、`created_at`、`updated_at`。

### 11.12 `notifications`

`id`、`family_id`、`recipient_member_id`、`type`、`title`、`body`、`entity_type`、`entity_id`、`dedupe_key UNIQUE`、`read_at`、`created_at`。

### 11.13 `idempotency_keys`

`id`、`member_id`、`key`、`request_hash`、`response_status`、`response_json`、`expires_at`；唯一键 `(member_id, key)`。保留 24 小时。

同一 key + 相同请求返回第一次结果；同一 key + 不同请求返回 409 `IDEMPOTENCY_KEY_REUSED`。

### 11.14 `audit_logs`

`id`、`family_id`、`actor_member_id`、`action`、`entity_type`、`entity_id`、`summary_json`、`request_id`、`created_at`。不记录邀请码明文、会话 token、备注全文或评价全文。

## 12. SQLite 配置与事务

连接初始化执行：

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA temp_store = MEMORY;
```

- 应用使用单个 `better-sqlite3` 连接，由进程内 Repository 共享。
- 订单创建、订单修改、状态流转、菜品新增/编辑/复制/启用/停用、菜品类型新增/编辑/启用/停用、菜品池批量编辑、邀请码轮换必须使用事务。
- 事务中不执行图片压缩、网络调用或其他慢操作。
- 乐观锁实体更新必须包含 `version` 条件并原子 `version = version + 1`。
- 迁移只通过版本化 SQL/Drizzle migration 执行，生产启动不允许 `push` 自动改表。
- 启动时若迁移失败，服务保持不健康并拒绝接收业务流量。

## 13. 图片存储

- 接受 JPEG、PNG、WebP，单文件最大 5MB。
- 根据文件内容嗅探格式，不信任扩展名和客户端 MIME。
- Sharp 自动旋转方向、移除 EXIF、限制最长边 1600px、转换为质量 82 的 WebP。
- 文件名使用 ULID，不包含原始文件名；路径为 `uploads/dishes/YYYY/MM/{id}.webp`。
- 上传目录不可执行脚本，响应设置 `Content-Type: image/webp`、`X-Content-Type-Options: nosniff` 和长期缓存头。
- 图片 URL 必须是相对地址 `/uploads/...`，禁止服务端下载外部 URL。
- 菜品保存后将上传记录标记为已引用；替换图片后，旧图片延迟 24 小时且确认无引用后删除。

## 14. 站内提醒任务

不使用浏览器推送。提醒分为事件提醒和定时提醒：

- 事件提醒在对应业务事务内创建，例如菜品池更新、订单提交、状态变化、需改菜、取消、管理员修改。
- 菜品或菜品类型新增、编辑、复制、启用或停用成功后，在同一业务事务内向唯一孕妇创建“菜品池更新”站内提醒；管理员不重复接收自己的操作提醒，家庭尚未绑定孕妇时不创建接收记录。菜品提醒的 `dedupe_key` 使用 `dish-pool:{familyId}:{dishId}:{dishVersion}`，类型提醒使用 `dish-type:{familyId}:{dishTypeId}:{dishTypeVersion}`；如孕妇关闭菜品池更新提醒，则不插入该类提醒记录。
- 定时任务每分钟检查餐次提醒时间、未点餐和已出餐超过 6 小时的订单。
- 使用确定性 `dedupe_key`，例如 `missing-order:{familyId}:{date}:{mealType}:{reminderAt}`，防止进程重启后重复提醒。
- 定时任务失败写结构化日志，下次运行继续补偿；不得阻塞 HTTP 服务。
- 已关闭某类站内提醒的成员不生成对应记录。

## 15. 安全要求

- 生产环境只接受 HTTPS，由 Caddy/Nginx 反向代理终止 TLS；不通过 VPN。
- 默认仅允许 `PUBLIC_BASE_URL` 同源请求，CORS 不开放通配符。
- 使用 Helmet；CSP 至少限制 `default-src 'self'`、图片为 `'self' data:`。
- 邀请码和管理员访问接口按 IP + 路由限流：默认 15 分钟最多 5 次失败；成功后重置失败计数。
- 普通 API 默认每 IP 每分钟 120 次，上传每分钟 10 次。
- SQLite 文件、备份、日志和原图目录不得由静态服务器直接暴露。
- 用户输入只按纯文本保存和返回；数据库查询全部参数化。
- 上传文件必须经过 Sharp 解码成功后才落入正式目录。
- 反向代理设置请求体上限；应用层再次校验。
- 不采集过敏、疾病、诊断等健康字段；严格校验拒绝未知字段。

## 16. 日志与可观测性

- 每个请求生成或接受合法的 `X-Request-Id`，响应回传。
- 记录方法、路径模板、状态码、耗时、成员 ID、角色和 requestId。
- 不记录 Cookie、Authorization、邀请码、Setup Token、请求正文、备注全文和评价全文。
- `GET /health/live` 仅表示进程存活。
- `GET /health/ready` 检查数据库可查询、迁移版本正确、上传/备份目录可写。
- 业务错误使用 `info/warn`，未知异常使用 `error` 并保留服务端堆栈。
- MVP 不依赖第三方监控服务，日志输出到 stdout 由 Docker 收集并轮转。

## 17. 备份与恢复

- 每天 03:00 使用 SQLite Online Backup API 创建一致性备份，不直接复制运行中的主数据库文件。
- 备份文件写入临时名称，完成后原子重命名；默认保留最近 7 天。
- 上传图片每日增量保留；可以按日期打包，但不得阻塞主请求线程。
- 提供 CLI：`npm run backup`、`npm run restore -- <backup-file>`。
- 恢复前校验文件存在、SQLite 完整性和 schema 版本；恢复操作要求停止业务写入并先备份当前数据库。
- 每次发布前至少在测试环境执行一次备份恢复演练。

## 18. 私有部署

推荐 Docker Compose：

```text
services:
  app:    Node.js API + 前端静态文件 + SQLite
  caddy:  HTTPS 证书与反向代理

volumes:
  app-data: /app/data
```

SQLite 是嵌入式文件，不启动独立数据库容器。`app-data` 必须持久化，包含数据库、上传图片和备份。

部署要求：

- `app` 仅暴露给 `caddy`，公网只开放 80/443。
- Caddy 对公网域名自动申请和续期证书；若仅家庭内网使用，需配置可信内网证书，仍不使用明文 HTTP。
- `/api/*` 和 `/uploads/*` 转发到 app；其他路径返回 React 静态文件并支持 SPA fallback。
- 容器以非 root 用户运行，数据卷目录只授予应用用户写权限。
- 停止时处理 SIGTERM：停止接收新请求、完成当前事务、关闭 SQLite 后退出。
- 发布前自动迁移；迁移成功后才切换健康状态。

## 19. 测试要求

### 19.1 单元测试

- 日期范围和 UTC/上海时区转换。
- 截止时间判定及管理员 override。
- 全部合法/非法订单状态流转。
- 邀请码标准化、HMAC 和轮换。
- 评价 24 小时编辑窗口。
- 图片 URL 白名单和输入严格校验。

### 19.2 数据库测试

- 每个家庭只能有一个有效管理员和一个有效孕妇。
- 每餐只能有一笔订单。
- 外键、唯一索引和版本更新有效。
- 订单、日志、提醒和幂等响应事务一致。
- WAL 下并发读写不会产生重复订单。
- 所有迁移可从空库顺序执行。

### 19.3 API 集成测试

1. 首次初始化只能成功一次。
2. 孕妇用邀请码 + 昵称加入，第二个不同昵称被拒绝。
3. 创建订单状态立即为 `SUBMITTED`，重复幂等请求不产生第二笔。
4. 孕妇截止后被拒绝，管理员提供原因后可以代点。
5. 菜品停用或不适用当前餐次后不可加入新订单，恢复启用后可按适用餐次重新加入。
6. 菜品创建或编辑时，空餐次类别、重复餐次类别、空菜品类型、跨家庭类型或停用类型均被拒绝。
7. 午餐查询 `GET /dish-types?mealType=lunch` 只返回至少关联一条午餐启用菜品的启用类型；传 `dishTypeId` 时只返回关联该类型的午餐菜品。
8. 类型重命名、停用和恢复使用 version；停用后类型不在孕妇端导航出现，历史订单快照仍展示下单时类型名称。
9. 旧 version 修改返回 409，不覆盖新数据。
10. `SUBMITTED -> SERVED -> COMPLETED` 生成完整日志和提醒。
11. 完成后可评价，24 小时后不能修改。
12. 上传非图片、超大图片、外部图片 URL 均被拒绝。
13. 跨家庭 ID 探测统一返回 404，不能泄露资源存在性。
14. 菜品或菜品类型新增、编辑、启用或停用后，唯一孕妇收到一条去重的菜品池更新提醒。

测试使用独立临时 SQLite 文件，测试结束后关闭连接并清理；禁止使用生产数据库路径。

## 20. OpenAPI 与前后台协作

- Zod 请求/响应 Schema 是接口契约单一来源，并生成 OpenAPI 3.1 文档。
- CI 生成 `openapi.json`，前端使用 `openapi-typescript` 生成 `src/api/generated.ts`。
- OpenAPI 变更导致生成类型变化时，前后端必须在同一变更中修复编译错误。
- 枚举值、错误码、日期语义和空值规则不得只写在实现代码中。
- API 新增字段应向后兼容；删除/改名字段需要新 API 版本。

## 21. 后端完成标准

- 全部 MVP API 有 Zod 校验、权限校验和 OpenAPI 定义。
- 数据库迁移可从空库执行，SQLite 开启 WAL 和外键。
- 孕妇提交订单后状态立即为 `SUBMITTED`，状态机无非法旁路。
- 幂等、唯一约束和 version 并发控制测试通过。
- 每个家庭只能绑定一名孕妇。
- 不存在过敏、浏览器推送、套餐和外部图片 URL 相关字段或接口。
- 图片、数据库和评价全部保存在私有服务器数据卷。
- HTTPS 直连部署不依赖 VPN，备份和恢复经过验证。
- 单元、数据库和 API 集成测试全部通过。
