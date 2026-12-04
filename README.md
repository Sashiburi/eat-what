# eat-what

家庭点菜应用：家庭成员点菜、接单、备餐记录与评价。后端是 Express 5 + TypeScript + SQLite 的单进程服务；前端是 React 19 + Vite + Ant Design 的 H5 应用。

## 环境要求

- Node.js >= 22（Node 20 会因 `better-sqlite3` 原生模块 ABI 不匹配而失败）
- npm（随 Node.js 提供）

## 后端快速开始

```sh
cd backend
npm ci
cp .env.example .env
```

把 `.env` 中的 `SETUP_TOKEN`、`SESSION_SECRET`、`INVITE_HMAC_SECRET` 改成互不相同的随机值：
`SETUP_TOKEN` 至少 24 字符，后两者至少 32 字符，且 `SESSION_SECRET` 不能与 `INVITE_HMAC_SECRET` 相同。

```sh
openssl rand -hex 24   # 填入 SETUP_TOKEN
openssl rand -hex 32   # 填入 SESSION_SECRET
openssl rand -hex 32   # 填入 INVITE_HMAC_SECRET
```

```sh
npm run db:migrate
npm run dev
```

服务默认监听 `http://localhost:3000`，存活检查为 `GET /health/live`。

## 前端快速开始

```sh
cd frontend
npm ci
npm run dev
```

开发服务器默认由 Vite 提供；接口请求地址见 `frontend/vite.config.ts` 与前端环境配置。

## 常用命令

后端命令均在 `backend/` 目录下执行：

| 命令 | 说明 |
| --- | --- |
| `npm test` | 运行 Vitest 测试（5 个测试文件，30 个用例） |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run lint` | ESLint（类型感知规则） |
| `npm run build` | 编译到 `dist/` |
| `npm start` | 运行编译产物 `dist/src/server.js`（需先 build） |
| `npm run db:migrate` | 应用 SQLite 迁移 |

前端命令均在 `frontend/` 目录下执行：

| 命令 | 说明 |
| --- | --- |
| `npm test` | 运行 Vitest 单元测试 |
| `npm run test:e2e` | 运行 Playwright 端到端测试 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run lint` | ESLint |
| `npm run build` | 类型检查并构建生产产物 |
| `npm run dev` | 启动 Vite 开发服务器 |

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `backend/` | 后端源码、迁移、测试；部署与运维说明见 `backend/README.md` |
| `frontend/` | H5 前端源码、单元测试与 Playwright 端到端测试 |
| `design-system/` | 设计系统资源 |
| `docs/` | 文档 |
| `PRD-今天吃什么.md` | 产品需求文档 |

## 说明

- 生产环境使用版本化 migration；服务启动时也会自动应用迁移，不使用 `drizzle-kit push`。
- 备份与恢复流程见 `backend/README.md`。
