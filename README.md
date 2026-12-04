# eat-what

家庭点菜应用：家庭成员点菜、接单、备餐记录与评价。后端是 Express 5 + TypeScript + SQLite 的单进程服务；H5 前端尚未实现。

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
openssl rand -hex 16   # 填入 SETUP_TOKEN
openssl rand -hex 32   # 填入 SESSION_SECRET
openssl rand -hex 32   # 填入 INVITE_HMAC_SECRET
```

```sh
npm run db:migrate
npm run dev
```

服务默认监听 `http://localhost:3000`。

## 常用命令

均在 `backend/` 目录下执行：

| 命令 | 说明 |
| --- | --- |
| `npm test` | 运行 Vitest 测试 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run lint` | ESLint |
| `npm run build` | 编译到 `dist/` |
| `npm start` | 运行编译产物 `dist/src/server.js` |

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `backend/` | 后端源码、迁移、测试；部署与运维说明见 `backend/README.md` |
| `frontend/` | H5 前端，规划中，目前仅有 spec / plan 文档 |
| `design-system/` | 设计系统资源 |
| `PRD-今天吃什么.md` | 产品需求文档 |

## 已知限制

- H5 前端尚未实现，仓库中没有可运行的前端代码。
- 迁移与启动相关问题正在当前并行分支上修复，尚未合并，也未在该分支验证。
