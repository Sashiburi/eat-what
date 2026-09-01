# 今天吃什么后端

## 私有服务器部署

在服务器准备 DNS 记录，并将 `DOMAIN` 和 `PUBLIC_BASE_URL` 配置为同一个 HTTPS 域名。复制 `.env.example` 为 `.env`，替换三个密钥：

```sh
openssl rand -hex 16
openssl rand -hex 32
openssl rand -hex 32
```

然后启动服务：

```sh
docker compose up -d --build
docker compose logs -f app
```

Caddy 只暴露 80/443，数据库、备份和上传目录保存在 `app-data` 卷中。首次初始化使用部署令牌调用 `POST /api/v1/setup`，初始化完成后将部署令牌作为管理员访问凭证使用。

## 备份与恢复

备份任务使用 SQLite Online Backup API，并保留最近 7 个备份：

```sh
docker compose exec app node dist/src/jobs/backupJob.js
```

恢复前停止 app，确认备份文件来自可信目录，再执行恢复并启动：

```sh
docker compose stop app
docker compose run --rm app node dist/src/jobs/restore.js /app/data/backups/eat-what-YYYY-MM-DD.sqlite
docker compose up -d app
```

恢复命令会先执行完整性检查，再原子替换数据库文件。不要在应用进程运行时直接替换数据库文件。

## 本地开发

```sh
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

服务启动时也会执行版本化 migration；生产环境不使用 `drizzle-kit push`。
