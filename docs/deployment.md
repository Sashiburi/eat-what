# 今天吃什么 · 部署方案

| 项 | 内容 |
|---|---|
| 版本 | v1.2（2026-10-08，**已实际部署并验证**，踩坑记录见 §2，全流程见 §11） |
| 目标服务器 | 火山云（Volcano Engine）`115.190.202.95`：4 核 / 3.8G 内存 / 40G 盘 / **CentOS Linux 8**（EOL 风险见 §11） |
| 访问形态 | **公网 IP + HTTP 直访**（无域名、无 HTTPS） |
| 部署范围 | 仅 `backend`（`frontend` 尚未实现，无源码） |
| 部署路径 | 宿主机 `/opt/eatwhat/backend` |
| 交付物 | 单机 Docker Compose：`app`（Node 22 + Express 5 + SQLite）+ `caddy`（HTTP 反代） |

---

## 1. 架构总览

```
家庭成员手机浏览器
        │  http://115.190.202.95:8080
        ▼
┌─ 火山云服务器（1 台，单机）─────────────────────┐
│  ┌─ docker compose ─────────────────────────┐  │
│  │  caddy (8080, HTTP)                      │  │
│  │    └─ reverse_proxy → app:3000           │  │
│  │  app (Node 22, 非 root)                  │  │
│  │    ├─ /api/v1/**      业务 API            │  │
│  │    ├─ /uploads/**     图片(需登录)         │  │
│  │    ├─ /health/*       健康检查            │  │
│  │    └─ 进程内定时任务(提醒/图片清理)         │  │
│  │  volume app-data:                        │  │
│  │    /app/data/db        SQLite(订单/菜品)  │  │
│  │    /app/data/uploads   家庭图片库          │  │
│  │    /app/data/backups   备份(保留 7 份)     │  │
│  └──────────────────────────────────────────┘  │
└────────────────────────────────────────────────┘
```

**为什么是这个形态（而不是别的）**

| 决策 | 理由 |
|---|---|
| 单机单容器，不用 K8s/负载均衡 | SQLite 单文件（WAL 模式）+ 进程内 `setInterval` 定时任务（`backend/src/server.ts:21-36`），多实例会重复发提醒、争抢数据库。**永远不要 `--scale` 或部署第二副本** |
| 不用云数据库/Redis | 架构约束：嵌入式 SQLite，无外部 DB 依赖（`backend/spec.md` ADR） |
| 端口用 **8080**，不用 80 | 国内云服务器对未备案的 80/443 访问存在拦截风险；非标端口可规避。将来迁域名+HTTPS 时再切回 80/443（见 §9） |
| 保留 Caddy（而非直接映射 app 端口） | 为将来前端静态托管（`file_server`）预留统一入口，且迁 HTTPS 时只改环境变量不动架构 |
| 图片存本地磁盘 | 代码已按本地磁盘实现（multer + sharp + `uploads` 表），无对象存储依赖 |

**当前已知缺口**（不影响本次部署，但列入排期）：
- `frontend/` 只有设计文档，无代码 → 本方案上线后只有 API 可用，根路径 `/` 返回 404 属预期；
- 订单日 0 点锁定任务未实现：代码仍是 `cutoff_time` + `CUTOFF_PASSED` 旧逻辑，与 `backend/spec.md` v1.4（`locked` 字段 + 0 点扫描）不一致，需开发补齐；

---

## 2. 部署前必须完成的代码改动（✅ 已全部完成，共 5 处）

以下改动已随 spec v1.4 代码基线一并实施并通过 lint/typecheck/test（16 用例，含订单日锁定全链路集成测试）。§2.1~§2.3 为部署前完成，§2.4~§2.5 为实际部署时踩坑后修复（**必须保留**）：

### 2.1 ~~阻塞一：生产环境强制 HTTPS，启动直接失败~~（已修复）

`backend/src/config/env.ts`：新增 `ALLOW_INSECURE_HTTP`（`'0'`/`'1'`，默认 `'0'`）。生产 + `http://` 且开关未开启 → 启动报错；显式置 1 放行。

### 2.2 ~~阻塞二：生产环境 Cookie 带 `Secure` 标志，HTTP 下登录态完全失效~~（已修复）

`backend/src/modules/auth/routes.ts:24`：`Secure` 标志改为与 `ALLOW_INSECURE_HTTP` 联动。

### 2.3 ~~配置不匹配：Caddy/compose 绑定域名与 80/443~~（已完成，⚠️ 实际部署时修正过一次写法）

`backend/Caddyfile` 为 `{$SITE_ADDRESS}`（**无默认值**）；`backend/docker-compose.yml` 为 `SITE_ADDRESS: ${SITE_ADDRESS:-:8080}`（默认 `:8080`）+ 8080 端口映射 + 双服务 json-file 日志轮转；`.env.example` 中 `SITE_ADDRESS=:8080`。

> ⚠️ **踩坑记录（2026-10-08 实际部署，caddy 无限重启）**：最初写法是 Caddyfile 内联默认值 `{$SITE_ADDRESS:8080}`。当容器内 `SITE_ADDRESS` 为空字符串时：取空值 → Caddyfile 首行变 ` {`（语法错误）；取默认值 → 首行变 `8080 {`，Caddy 会把 `8080` 当**主机名**（而非端口监听）解析，同样无效。两种路径都导致 `caddy` 容器 `Restarting (1)`。
> **正确做法**：Caddyfile 用 `{$SITE_ADDRESS}`（不含默认值），默认值放在 compose 的 `${SITE_ADDRESS:-:8080}`（保证容器内变量永不为空），`.env` 里显式写 `SITE_ADDRESS=:8080`。

### 2.4 部署期修复：`Dockerfile` 卷权限（必须保留）

```dockerfile
RUN mkdir -p /app/data/db /app/data/uploads /app/data/backups && chown -R node:node /app/data
```

缺失 `chown` 时：`mkdir` 以 root 创建 `/app/data/*`，named volume 首次挂载继承 **root 属主**，而进程以 `node`（uid 1000）运行 → SQLite 建库 `Permission denied`，容器启动即失败。

### 2.5 部署期修复：`Dockerfile` 构建加速（npm 国内源）

```dockerfile
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm config set registry $NPM_REGISTRY
```

build 与 runtime 两个 stage 都要加；否则 `npm install`/`npm ci` 走 npmjs.org，国内构建极慢。

> 同步完成的关键修复：迁移文件 `0000_initial.sql` 补上了 drizzle 标准的 `--> statement-breakpoint` 分隔符（better-sqlite3 不支持多语句单次执行，旧文件执行 `db:migrate` 必然失败，属存量 bug）；已在空库上完成迁移验证。

---

## 3. 关键运行约束（部署与运维时必须遵守）

| 约束 | 说明 |
|---|---|
| `PUBLIC_BASE_URL` 必须与实际访问地址**完全一致（含端口）** | `backend/src/middleware/originGuard.ts` 对 POST/PATCH/DELETE 校验 `Origin` 头严格等于 `PUBLIC_BASE_URL` 的 origin。配错 → 所有写请求 403 `ORIGIN_NOT_ALLOWED`。本方案固定为 `http://115.190.202.95:8080` |
| 手动 curl 调用写接口必须带 Origin 头 | 同上。例：`curl -X POST ... -H 'Origin: http://115.190.202.95:8080'` |
| `SESSION_SECRET` 与 `INVITE_HMAC_SECRET` 必须不同，均 ≥32 字符 | `env.ts:28-30` 启动强校验 |
| `SETUP_TOKEN` ≥24 字符 | 初始化后它就是管理员访问凭证，必须随机生成、妥善保管 |
| 三个密钥只存在服务器 `.env`，绝不提交 git | `.dockerignore` 已排除 `.env`，保持现状 |
| 宿主机/容器时区必须为 `Asia/Shanghai` 且 NTP 开启 | 提醒任务按本地时间匹配（`notificationJob`），将来的 0 点锁定任务同样依赖准确时间 |
| 数据全在 `app-data` 卷 | 删卷 = 删库。迁移/重装必须先备份 |

---

## 4. 服务器初始化

> 以下命令均以 `root` 登录服务器执行。**实际服务器为 CentOS Linux 8**（探测结果见 §4.0），故 §4.1 不用 ufw（firewalld 未启用，靠火山云安全组）、§4.2 用 dnf 手动安装、§4.4 NTP 由 chronyd 提供。若换 Ubuntu 系机器，对应替换即可。

### 4.0 规格与系统探测（第一步，先做）

```sh
nproc; free -h; df -h / ; cat /etc/os-release | head -3; uname -m; timedatectl
```

**实际探测结果（2026-10-08）**：

| 项 | 值 |
|---|---|
| 系统 | CentOS Linux 8（主机名 `iv-yebkmpv5s0xjd1v7sq5d`）⚠️ 2021-12-31 已 EOL，无安全更新，见 §11 |
| CPU / 内存 / 磁盘 | 4 核 / 3.8G（可用 3.1G）/ 40G（可用 35G） |
| swap | 0 → 已补 2G（见 §4.5） |
| 时区 | Asia/Shanghai（CST+0800），NTP 已同步（chronyd active）✅ |

**决策表**：

| 探测结果 | 处置 |
|---|---|
| 内存 ≥2G | 直接部署（实际 4G，仍补了 swap 做保险） |
| 内存 1G | 必须先加 2G swap（构建期 `npm install` + `tsc` + 原生模块编译可能 OOM），见 §4.5 |
| 磁盘 <10G 可用 | 清理或扩容（SQLite+图片+7 份备份预计 <1G/年，留余量） |
| `timedatectl` 显示 NTP 未同步 | 先修时间（见 §4.4） |

### 4.1 SSH 加固（最优先，因为 root 密码已经泄露过）

```sh
# 1. 立即改 root 密码
passwd root

# 2. 在你本地机器生成密钥并上传（本地执行）
ssh-keygen -t ed25519 -C "eatwhat-deploy" -f ~/.ssh/eatwhat_volc
ssh-copy-id -i ~/.ssh/eatwhat_volc.pub root@115.190.202.95

# 3. 服务器上禁用密码登录（先确认密钥能登录再做！）
#    实际环境：/etc/ssh/sshd_config 无 Include、无 sshd_config.d/，直接改主文件即可
grep -n "^Include" /etc/ssh/sshd_config   # 无输出才可省略 drop-in 排查
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
sshd -t && systemctl restart sshd        # 先语法自检，避免锁死自己
grep -E "^(PasswordAuthentication|PermitRootLogin)" /etc/ssh/sshd_config

# 4. CentOS 8 防火墙处置（实际环境 firewalld 为 inactive，保持不启用，靠安全组即可）
systemctl is-active firewalld            # 输出 inactive → 什么都不用做
# 若输出 running，则执行：
#   firewall-cmd --permanent --add-port=22/tcp --add-port=8080/tcp && firewall-cmd --reload
```

同时在**火山云控制台**放行安全组入方向规则 `22`、`8080`（TCP）。路径：控制台 → 云服务器 ECS → 实例详情 → 安全组 → 入方向规则（SSH 22 建议将源地址限制为你的常用 IP）。**不要**放行 3000。

> 实际安全组观察（2026-10-08）：`8080` 已放行（`0.0.0.0/0`）✅；`22` 为 `0.0.0.0/0`（建议改为本人公网 IP `/32`）；`8888`/`18789` 为历史遗留放行且无服务监听（可删）；`3389`（Windows RDP）在 Linux 机上无用途（可删）。
>
> 另：该机自带系统 nginx 监听 80（默认欢迎页），已 `systemctl disable --now nginx` 停用，避免占用 80 与暴露版本信息。

### 4.2 安装 Docker（含国内镜像加速）

> **火山云暂未提供官方 Docker Hub 加速源**：`mirrors.volces.com` / `mirrors.ivolces.com` 仅是 OS 软件包镜像站（yum/apt 源），**不能**用作 `registry-mirrors`。拉取 `node`、`caddy` 等公共镜像前必须先配置第三方加速器，否则大概率超时。

```sh
# ⚠️ CentOS 8 实际安装方式（2026-10-08 验证）：
# 不要直接用 get.docker.com 脚本——它会连带安装 docker-model-plugin，
# 该包在 el8 仓库中不存在，dnf --best 会整条事务原子失败，导致 docker 全套装不上。
dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin

# 若官方源 el8 包已下架，换阿里云镜像源后重试：
#   dnf config-manager --add-repo https://mirrors.aliyun.com/docker-ce/linux/centos/docker-ce.repo
#   dnf makecache

systemctl enable --now docker

# 配置 Docker Hub 第三方加速器（多源冗余）
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'EOF'
{
  "registry-mirrors": [
    "https://docker.1ms.run",
    "https://docker.ketches.cn",
    "https://docker.m.daocloud.io"
  ]
}
EOF
systemctl daemon-reload
systemctl restart docker

docker --version && docker compose version   # 实际：26.1.3 / v2.27.0
docker run --rm hello-world                  # 验证公共镜像能正常拉取
```

> 加速器为第三方公益源，存在失效可能。若 `hello-world` 拉取失败，逐个测试更换；长期稳定方案可将 `caddy:2-alpine` 等基础镜像托管到火山云容器镜像服务 CR（同地域内网拉取）。

### 4.3 部署目录

```sh
mkdir -p /opt/eatwhat        # 实际部署路径：/opt/eatwhat/backend
```

### 4.4 时区与 NTP

```sh
# CentOS 8：chronyd 默认已启用，实测 timedatectl 直接显示 "NTP service: active"
timedatectl set-timezone Asia/Shanghai
systemctl is-active chronyd    # active 即无需其他操作
timedatectl                    # 确认 "NTP service: active" 且时间正确
```

> `systemd-timesyncd` 是 Ubuntu 系组件，**CentOS 上不存在**，不要执行 `systemctl enable systemd-timesyncd`。

（容器内时区由 `.env` 的 `TZ=Asia/Shanghai` 控制，与宿主机保持一致。）

### 4.5 swap（1G 内存必须加；4G 建议加，成本为零）

```sh
fallocate -l 2G /swapfile && chmod 600 /swapfile
mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
swapon --show   # 确认 2G 已生效
```

### 4.6 国内网络适配：npm 源（重要）

Docker 构建时容器内 `npm install` 默认走 npmjs.org，国内极慢甚至超时。**已在 `backend/Dockerfile` 的 build 与 runtime 两个 stage 加入**（用 ARG，便于覆盖，见 §2.5）：

```dockerfile
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm config set registry $NPM_REGISTRY
```

---

## 5. 应用部署步骤

### 5.1 上传代码（本地机器执行）

实际采用 **tar + scp**（最省事；后续若建远端仓库可改 `git push` + `git clone`）：

```sh
# 1. 打包（排除 node_modules/dist/.env/data）
cd /Users/aa/myspace/eat-what
tar -czf /tmp/eatwhat-backend.tar.gz \
  --exclude='backend/node_modules' --exclude='backend/dist' \
  --exclude='backend/.env' --exclude='backend/data' --exclude='backend/coverage' \
  backend

# 2. 上传并解压到 /opt/eatwhat
scp -i ~/.ssh/eatwhat_volc /tmp/eatwhat-backend.tar.gz root@115.190.202.95:/tmp/
ssh -i ~/.ssh/eatwhat_volc root@115.190.202.95 \
  'mkdir -p /opt/eatwhat && tar -xzf /tmp/eatwhat-backend.tar.gz -C /opt/eatwhat'
```

> 实际包体 138K / 76 文件（macOS 打包时 tar 会提示 `Ignoring unknown extended header keyword 'LIBARCHIVE.xattr...'`，无害）。

### 5.2 编写 `.env`（服务器上执行）

```sh
cd /opt/eatwhat/backend

# 一步生成完整 .env（三密钥随机；后两个必须不同）
printf "%s\n" \
  "NODE_ENV=production" \
  "PORT=3000" \
  "TZ=Asia/Shanghai" \
  "PUBLIC_BASE_URL=http://115.190.202.95:8080" \
  "DATABASE_PATH=/app/data/db/eat-what.sqlite" \
  "UPLOAD_DIR=/app/data/uploads" \
  "BACKUP_DIR=/app/data/backups" \
  "SETUP_TOKEN=$(openssl rand -hex 24)" \
  "SESSION_SECRET=$(openssl rand -hex 32)" \
  "INVITE_HMAC_SECRET=$(openssl rand -hex 32)" \
  "SESSION_TTL_DAYS=30" \
  "TRUST_PROXY=1" \
  "LOG_LEVEL=info" \
  "ALLOW_INSECURE_HTTP=1" \
  "SITE_ADDRESS=:8080" > .env

chmod 600 .env
```

`.env` 最终 15 项内容（与实际部署一致）：

```sh
NODE_ENV=production
PORT=3000
TZ=Asia/Shanghai
PUBLIC_BASE_URL=http://115.190.202.95:8080
DATABASE_PATH=/app/data/db/eat-what.sqlite
UPLOAD_DIR=/app/data/uploads
BACKUP_DIR=/app/data/backups
SETUP_TOKEN=<hex 24 随机值>
SESSION_SECRET=<hex 32 随机值>
INVITE_HMAC_SECRET=<hex 32 随机值>
SESSION_TTL_DAYS=30
TRUST_PROXY=1
LOG_LEVEL=info
ALLOW_INSECURE_HTTP=1
SITE_ADDRESS=:8080
```

> ⚠️ 关键项：`PUBLIC_BASE_URL` 必须与访问地址**逐字符一致（含端口）**，否则 originGuard 会拒绝所有 POST；`SITE_ADDRESS=:8080` **不能留空**（见 §2.3 踩坑）；`ALLOW_INSECURE_HTTP=1` 才允许 HTTP 启动与无 `Secure` cookie。

### 5.3 构建并启动

```sh
docker compose up -d --build
docker compose logs -f app    # 看到 "listening on 3000" 即成功
```

### 5.4 初始化家庭（一次性）

先确认系统未初始化，再执行 setup（**注意必须带 Origin 头**，原因见 §3）：

```sh
curl http://115.190.202.95:8080/api/v1/system/status
# → data.setupRequired: true 才继续

curl -X POST http://115.190.202.95:8080/api/v1/setup \
  -H 'Content-Type: application/json' \
  -H 'Origin: http://115.190.202.95:8080' \
  -H "X-Setup-Token: <你的 SETUP_TOKEN>" \
  -d '{"familyName":"我们家","adminNickname":"管理员"}'
```

响应中会返回管理员会话 cookie（`eat_session`）和**家庭邀请码（inviteCode）**——邀请码用于家庭成员通过 `POST /api/v1/auth/join` 加入，请转告家庭成员保存。

> ✅ 实际执行（2026-10-08）：返回 HTTP 201，家庭「喵屋」创建，管理员「大聪明他爹」；邀请码已由管理员保存（不记录于本文件）。注意 `setupSchema` 为 strict 模式，body **只允许** `familyName` 与 `adminNickname` 两个字段。

### 5.5 部署验证清单

```sh
curl http://115.190.202.95:8080/health/live    # {"status":"ok"}
curl http://115.190.202.95:8080/health/ready   # {"status":"ready"}（校验迁移表）
curl http://115.190.202.95:8080/api/v1/system/status   # setupRequired: false
curl http://115.190.202.95:8080/api/openapi.json | head -c 200
docker compose ps   # app 与 caddy 均为 healthy/running
```

手机浏览器（蜂窝网络）访问 `http://115.190.202.95:8080/health/live` 确认公网可达。

> ✅ 实际验证（2026-10-08，从公网发起）：`/health/ready` 与 `/health/live` 均 200；`docker compose ps` 显示 `backend-app-1 (healthy)`、`backend-caddy-1 (Up, 0.0.0.0:8080->8080)`；根路径 `/` 返回 404（前端未部署，符合预期）。

---

## 6. 数据备份

### 6.1 服务器每日自动备份（宿主机 cron）

实际写入 `/etc/cron.d/eatwhat-backup`（独立文件，比 root crontab 更明确）：

```sh
cat > /etc/cron.d/eatwhat-backup <<'EOF'
# eat-what daily backup at 03:00
0 3 * * * root cd /opt/eatwhat/backend && docker compose exec -T app node dist/src/jobs/backupJob.js >> /var/log/eatwhat-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/eatwhat-backup
systemctl is-active crond    # active
```

验证：`docker compose exec -T app sh -c 'ls -la /app/data/backups/'`（实际已生成 `eat-what-2026-10-08.sqlite`，属主 `node:node`）。

备份保留最近 7 份，存于 `app-data` 卷内。

### 6.2 异机拉取（强烈建议，同盘不算备份）

本地机器每日拉取：

```sh
# 本地 crontab（macOS 可用 launchd 或手动定期执行）
rsync -avz root@115.190.202.95:/opt/eatwhat/backend/ ./eat-what-backup/ --include='*.sqlite' --filter='+ */' --exclude='*'
```

更稳的方式：`docker compose cp app:/app/data/backups/. ./local-backups/` 后再归档。

### 6.3 恢复流程

```sh
cd /opt/eatwhat/backend
docker compose stop app
docker compose run --rm app node dist/src/jobs/restore.js /app/data/backups/eat-what-YYYY-MM-DD.sqlite
docker compose up -d app
```

恢复脚本自带完整性检查与原子替换；**不要**在应用运行时直接替换数据库文件。

---

## 7. 升级流程（发新版本）

```sh
# 本地
rsync -avz --exclude node_modules --exclude dist --exclude data --exclude .env --exclude '*.sqlite*' \
  /Users/aa/myspace/eat-what/backend/ root@115.190.202.95:/opt/eatwhat/backend/

# 服务器
cd /opt/eatwhat/backend
docker compose up -d --build     # 迁移随启动自动执行（版本化 migration，不用 drizzle-kit push）
docker compose logs -f app
curl http://127.0.0.1:8080/health/ready   # caddy 反代，本机也走 8080
```

---

## 8. 本方案的已知限制与风险（已确认接受）

| 风险/限制 | 影响 | 缓解 |
|---|---|---|
| **全程明文 HTTP** | 会话 cookie、家庭成员数据、图片在公网可被嗅探；公共 WiFi 下有会话劫持风险 | 仅家庭使用、敏感度低可接受；管理员避免在公共网络登录；**上线后尽快迁 HTTPS（§9）** |
| **非安全上下文（非 HTTPS）** | 浏览器按"不安全"标识；PWA/Service Worker、剪贴板等部分 Web API 不可用 → **将来的 H5 前端不能做离线缓存/推送** | 前端按纯在线 H5 设计即可；如需 PWA 必须迁 HTTPS |
| IP 直访 | 换服务器/IP 后所有成员要重新收藏地址；`PUBLIC_BASE_URL`、`Origin` 全部要改 | 迁域名时可一次性解决 |
| 单点单盘 | 服务器故障即全停 | 每日备份 + 异机拉取（§6.2） |
| 无域名备案拦截风险 | 国内云厂商（含火山云）对未备案的 80/443 访问可能拦截 | 用 8080 非标端口规避 |
| root 密码曾泄露 | 服务器可能被撞库 | §4.1 第一步就是改密+密钥登录，**不可跳过** |

---

## 9. 前端发布与域名迁移

### 9.1 前端静态托管（已实现）

前端构建产物由 Caddy 同源托管（容器内 `/srv/frontend`，挂载宿主机 `/opt/eatwhat/backend/frontend-dist`），`/api/*` 与 `/uploads/*` 转发到应用容器 —— 同源部署天然满足 originGuard，无需 CORS 配置。

**发布前端（每次改版）**：

```sh
# 1. 本地（frontend 目录）
npm run build
tar -czf /tmp/eatwhat-frontend-dist.tar.gz -C dist .
scp -i ~/.ssh/eatwhat_volc /tmp/eatwhat-frontend-dist.tar.gz root@115.190.202.95:/tmp/

# 2. 服务器
ssh -i ~/.ssh/eatwhat_volc root@115.190.202.95
cd /opt/eatwhat/backend
# ⚠️ 只能清空目录内容，**不要** rm -rf 目录本身：
# 该目录是 caddy 容器的 bind mount 源，删除目录会让容器内的 /srv/frontend 指向
# 已被删除的 inode，表现为**全站 404**（此时执行 `docker compose restart caddy` 可恢复）。
rm -rf frontend-dist/*
tar -xzf /tmp/eatwhat-frontend-dist.tar.gz -C frontend-dist

# 3. 验证（分别在服务器与本地执行）
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/          # 200
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/orders   # 200（SPA fallback）
```

> 静态目录是只读挂载，产物更新**无需重启** caddy；只有 `Caddyfile` 或 `docker-compose.yml` 变更时才需要 `docker compose up -d caddy`。

**构建分包策略（`frontend/vite.config.ts`）**：`route.lazy` 让每个页面独立成 chunk（gzip 1.4-8KB），`vendor-react`（gzip 101KB）与 `vendor-data`（gzip 19KB）固定分包便于长缓存；带 hash 的 `/assets/*` 由 Caddy 设置 `Cache-Control: immutable`，`index.html` 不缓存以保证发版即时生效。

### 9.2 将来迁移：域名 + HTTPS（目标终态）

架构不变，仅改配置，数据/容器无需重建：

1. 域名备案 + DNS A 记录指向服务器 IP；
2. 服务器 `.env` 修改：
   - `PUBLIC_BASE_URL=https://你的域名`
   - `ALLOW_INSECURE_HTTP=0`
   - `SITE_ADDRESS=你的域名`
3. `docker-compose.yml` caddy 端口改为 `80:80`、`443:443`，安全组放行 80/443；
4. `docker compose up -d` —— Caddy 自动签发并续期 Let's Encrypt 证书；
5. 家庭成员改用新域名访问（旧 IP 会话 cookie 因 origin 变化需重新登录）。

静态托管**已实现**（见 §9.1），当前 `Caddyfile` 形态如下（站点地址写法与 §2.3 一致，**不要**内联 `:8080` 默认值）：

```
{$SITE_ADDRESS} {
  encode gzip
  request_body { max_size 6MB }

  @hashedAssets path /assets/*
  header @hashedAssets Cache-Control "public, max-age=31536000, immutable"

  handle /api/* { reverse_proxy app:3000 }
  handle /uploads/* { reverse_proxy app:3000 }
  handle {
    root * /srv/frontend
    try_files {path} /index.html
    file_server
  }
}
```

---

## 10. 交付验收清单

- [x] §2 五处代码改动完成，`backend/tests` 通过（lint / typecheck / 16 用例全绿）
- [x] 服务器：密钥登录生效、密码登录已禁用（`PermitRootLogin prohibit-password`）
- [x] 时区 `Asia/Shanghai`、chronyd NTP 同步正常
- [x] `docker compose ps` 两服务正常（`app` healthy / `caddy` Up）
- [x] `/health/ready`、`/health/live` 公网均 200
- [x] 前端已上线：`/` 与 SPA 深链（如 `/manage/dishes`）均 200，`/assets/*` 带 `immutable` 缓存头
- [x] 前后端真实联调通过：管理员登录、类型/菜品创建与按餐次查询（并修复 `dish-types` 500）
- [x] `system/status` 返回 `setupRequired: false`、`apiVersion: 1`（2026-10-08 复核）
- [x] setup 完成（家庭「喵屋」，2026-10-08），邀请码已由管理员保存
- [x] 每日备份 cron 已生效（`/etc/cron.d/eatwhat-backup`），并完成一次手动备份验证
- [ ] 安全组：22 限源 IP + 清理遗留规则（3389/8888/18789）——见 §11 遗留清单
- [ ] 异机备份拉取（§6.2）——见 §11 遗留清单
- [ ] 一次完整"备份 → 恢复"演练通过
- [ ] 用手机（蜂窝网络）完成一次"上传图片 → 下单"全链路（待前端上线）

---

## 11. 实际部署记录（2026-10-08，已完成）

| 阶段 | 实际结果 |
|---|---|
| 服务器初始化 | CentOS 8 探测 → swap 2G → Docker 26.1.3 + Compose v2.27.0（dnf 手动安装）→ SSH 加固（仅密钥）→ 自带 nginx 停用 |
| 代码上传 | `tar.gz`（138K / 76 文件）经 `scp` 上传，解压至 `/opt/eatwhat/backend` |
| 配置 | `.env` 15 项：三密钥（hex 24/32/32）、`PUBLIC_BASE_URL=http://115.190.202.95:8080`、`ALLOW_INSECURE_HTTP=1`、`SITE_ADDRESS=:8080` |
| 构建 | 镜像 `backend-app` 325MB；约 5 分钟（含 node:22 基础镜像拉取，Docker Hub 加速器有效） |
| 排障记录 | ① `get.docker.com` 脚本因 `docker-model-plugin` 在 el8 不存在导致整条事务失败 → 改 `dnf install` 手动装；② `Dockerfile` 卷权限与 npm 源（§2.4/§2.5）；③ `Caddyfile` 的 `SITE_ADDRESS` 空值 → caddy 重启循环（§2.3） |
| 验证 | 公网 `/health/ready` → 200 `ready`；`/health/live` → `ok`；`/` → 404（前端未部署，预期） |
| 初始化 | `/api/v1/setup` → HTTP 201，家庭「喵屋」、管理员「大聪明他爹」（邀请码不记录于文档） |
| 备份 | `/etc/cron.d/eatwhat-backup` 每日 03:00 + 手动执行生成 `eat-what-2026-10-08.sqlite`（260KB） |
| 前端上线（Phase 7） | `dist` 产物（分包后最大 chunk 324KB，无体积告警）上传至 `/opt/eatwhat/backend/frontend-dist`，Caddy 同源托管 + SPA fallback；外网 `/` 与深链 `/manage/dishes` 均 200，`/assets/*` 返回 `immutable` 缓存头 |
| 真实联调 | 以管理员会话跑通类型/菜品创建与查询；**发现并修复** `GET /dish-types?mealType=` 500（SQL 绑定参数比占位符多一个，`better-sqlite3` 直接抛错），已补回归测试并重新部署 app |

### 遗留风险与待办

1. **CentOS Linux 8 已 EOL**（2021-12-31，无安全补丁）。当前缓解：安全组收敛 + 仅密钥 SSH + 单体家庭应用。中期建议迁移 AlmaLinux/Rocky 9 或火山 veLinux（按 §4~§5 重放流程，数据用备份文件迁移）。
2. **安全组遗留**：`3389`（Windows RDP，Linux 无用）、`8888`、`18789`（无服务监听）可删除；`22` 目前 `0.0.0.0/0`，建议改为常用公网 IP `/32`。
3. **异机备份未配置**（§6.2）：同盘备份不算备份，建议尽快做（本地 Mac 定时拉取或对象存储）。
4. **前端未实现**：根路径 404 属预期；上线时按 §9 补 Caddy 静态托管规则。
5. **订单日 0 点锁定**：代码已按 spec v1.4 实现并通过集成测试，但**生产首次跨日（次日 00:05 后）需人工复核**一次锁定行为与提醒通知。

---

## 附录：常用运维命令

```sh
docker compose ps                       # 状态
docker compose logs -f app              # 跟踪日志（pino 格式）
docker compose restart app              # 重启应用
docker compose exec app node -e "console.log(new Date().toString())"  # 核对容器时间
docker compose exec -T app node dist/src/jobs/backupJob.js            # 手动备份
du -sh /var/lib/docker/volumes/*        # 卷占用
```
