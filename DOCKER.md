# Docker 单镜像部署

生产环境只跑一个容器：前端构建产物和 Go API 在同一个镜像里。

| 内容 | 位置 | 端口 |
| --- | --- | --- |
| Vue 静态文件 | `/app/web`（镜像内，来自 `frontend/dist`） | 容器 `8080` |
| REST API | `/api/...` | 同上 |
| 探针 | `/healthz`、`/readyz` | 同上 |
| MySQL | **不在容器里**，自建/外部实例 | 由 `MYSQL_DSN` 决定 |

Go 进程用 `APP_STATIC_DIR` 托管静态文件，SPA 路由未知路径回退 `index.html`，
`/api` 下的未知路径仍返回 JSON 404。容器只绑定宿主机 `127.0.0.1:8789`
（8080 被其他项目占用；容器内仍是 8080），公网映射交给宿主机上的
Nginx / 负载均衡 / 防火墙。

镜像构建和推送参考同仓库其他项目：`docker-push.sh` 在本机构建并推到腾讯云
TCR，`docker-pull.sh` 在服务器拉取并重建容器。

## 前置

1. Docker Engine / Docker Desktop + Compose v2。
2. 一台 MySQL 8（自建或云数据库），已创建业务库并导入 `database/001_initial.sql`。
3. 数据库允许容器来源地址连接：
   - 数据库在宿主机上：MySQL 需监听 `0.0.0.0` 或 docker 网桥地址，
     并给应用账号授权容器网段（例如 `'terminal'@'172.%'`）。
   - 远程数据库：放行安全组/防火墙的 3306，账号授权到服务器出口 IP 或 `%`。
4. 应用账号只需业务表的 `SELECT, INSERT, UPDATE, DELETE`；DDL 用迁移账号执行。

## 1. 准备 backend/.env

`backend/.env` 不进版本库，服务器上要按生产环境写。`docker-compose.yml`
用 `env_file` 读取它，并用 `environment` 覆盖 `APP_ADDR=0.0.0.0:8080`
（容器内必须监听所有网卡）。

```dotenv
APP_ORIGIN=https://terminal.example.com
APP_COOKIE_SECURE=true
HL_NETWORK=testnet

# 数据库在宿主机上
MYSQL_DSN=terminal:密码@tcp(host.docker.internal:3306)/hyperliquid?parseTime=true&loc=UTC
# 远程数据库（推荐 TLS，且校验服务器身份）
# MYSQL_DSN=terminal:密码@tcp(db.example.com:3306)/hyperliquid?parseTime=true&loc=UTC&tls=true
# 私有 CA
# MYSQL_TLS_CA=/app/certs/mysql-ca.pem

# APP_ADDR 由 compose 覆盖，写在这里也不影响容器端口映射
APP_ADDR=0.0.0.0:8080
```

要点：

- `APP_ORIGIN` 必须等于浏览器访问站点时的来源（协议 + 域名 + 端口，不带路径），
  否则带 `Origin` 头的 `POST/PATCH/DELETE` 会被后端以 403 拒绝。
- HTTPS 站点必须同时设 `APP_COOKIE_SECURE=true`，否则启动校验失败。
- `HL_NETWORK` 与前端构建时的 `VITE_HL_NETWORK` 必须一致；默认都是 `testnet`。
  切 `mainnet` 需要用 `VITE_HL_NETWORK=mainnet ./docker-push.sh` 重新构建前端，
  并在 `.env` 里设 `HL_NETWORK=mainnet`。
- 私有 CA 时，取消 `docker-compose.yml` 里 `volumes` 的注释，把 PEM 挂到
  `/app/certs/mysql-ca.pem`。系统 CA 可用时直接用 `tls=true`。
- 生产环境不要写 `tls=skip-verify`。

## 2. 本机构建并推送

Git Bash，项目根目录。构建前 `backend/.env` 必须存在（脚本会检查），
本地值即可，不必是生产值；生产配置在服务器上另写。

```bash
./docker-push.sh
```

脚本会：

1. 必要时启动 Docker Desktop；
2. `frontend/node_modules` 不存在时执行 `npm ci`（默认 npmmirror）；
3. 以 `VITE_API_URL=/api`、`VITE_HL_NETWORK=testnet` 运行 `npm run build`；
4. `docker compose -f docker-compose.yml build`；
5. 打标签并推送到
   `ccr.ccs.tencentyun.com/keleiyun/hyperliquid-terminal:latest`。

登录密码交互输入，留空则沿用本机已有凭据。

可在命令前覆盖：

```bash
TCR_NAMESPACE=你的命名空间 VITE_HL_NETWORK=testnet ./docker-push.sh
```

仓库地址、命名空间、账号 ID 也分别可用 `TCR_REGISTRY`、`TCR_NAMESPACE`、
`TCR_USERNAME` 覆盖。

手动构建（不走脚本）时，必须先有前端产物：

```bash
cd frontend
VITE_API_URL=/api VITE_HL_NETWORK=testnet npm ci && npm run build
cd ..
docker compose -f docker-compose.yml build
```

## 3. 服务器首次部署

服务器**不需要源代码**：镜像在本机构建，服务器只负责拉镜像和起容器。
最少只需要这 4 个文件（`database/001_initial.sql` 仅初始化数据库时用）：

```text
docker-compose.yml
docker-compose.prod.yml
docker-pull.sh
backend/.env
```

以 `/opt/hyperliquid-terminal` 为例：

```bash
sudo mkdir -p /opt/hyperliquid-terminal/backend
sudo chown -R "$USER" /opt/hyperliquid-terminal

# 从本机传部署文件（或者服务器能访问 Git 时直接 clone，整仓库也可以）
rsync -av docker-compose.yml docker-compose.prod.yml docker-pull.sh \
  user@服务器:/opt/hyperliquid-terminal/

# 写生产配置（数据库、APP_ORIGIN、HL_NETWORK 等）
vi /opt/hyperliquid-terminal/backend/.env

# 初始化业务库（全新库时执行一次，二选一）
mysql -h <数据库地址> -u <迁移账号> -p hyperliquid < database/001_initial.sql

cd /opt/hyperliquid-terminal
chmod +x docker-pull.sh
./docker-pull.sh
```

服务器没有 `Dockerfile`、`backend/`、`frontend/` 也能正常工作，
`docker-pull.sh` 用 `--no-build` 只用 TCR 拉下来的镜像。

`docker-pull.sh` 等价于：

```bash
docker login ccr.ccs.tencentyun.com --username=100006360765
docker compose -f docker-compose.yml -f docker-compose.prod.yml pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build
```

## 4. 验证

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=100 terminal

curl -I  http://127.0.0.1:8789/
curl -s  http://127.0.0.1:8789/healthz
curl -s  http://127.0.0.1:8789/readyz
curl -s  http://127.0.0.1:8789/api/config
```

- `/` 应返回 HTML；
- `/healthz` 返回 `{"status":"ok"}`；
- `/readyz` 返回 `{"status":"ready"}`，503 表示连不上 MySQL；
- `/api/config` 的 `network` 应与前端构建时的网络一致。

## 5. HTTPS 反向代理

单镜像模式下 Go 自己托管静态文件，反向代理整站转发即可，不需要
`root` 和 `try_files`：

```nginx
server {
    listen 443 ssl;
    server_name terminal.example.com;

    location / {
        proxy_pass http://127.0.0.1:8789;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
        client_max_body_size 16k;
        add_header Strict-Transport-Security "max-age=31536000" always;
    }
}
```

CSP 的 `connect-src` 限制在本站与当前 Hyperliquid API 主机的 HTTPS/WSS。
后端按直接 TCP 客户端 IP 限流；反向代理下所有请求会共享代理地址的额度，
边缘最好也按客户端 IP 限流。

## 更新

本机改完代码：

```bash
./docker-push.sh
```

服务器：

```bash
./docker-pull.sh
```

镜像里包含前端产物，**改了前端也必须重新构建并推送**，只拉代码不会生效。

## 排障

- **容器起不来**：`docker compose ... logs terminal`。常见原因是
  `backend/.env` 的 `APP_ORIGIN` / `APP_COOKIE_SECURE` 组合不合法，
  或 `MYSQL_DSN` 写了宿主机 `127.0.0.1`。容器里的 `127.0.0.1` 是它自己，
  数据库在宿主机时用 `host.docker.internal`。
- **`/readyz` 503**：数据库不可达。检查 DSN、账号授权来源、安全组；
  远程实例还需确认 TLS 参数（`tls=true` 或 `MYSQL_TLS_CA`）。
- **页面能开，接口 403 `invalid_origin`**：浏览器来源与 `APP_ORIGIN` 不一致。
  带上端口和协议逐字比对，例如 `https://terminal.example.com`。
- **登录 Cookie 不生效**：HTTPS 站点没设 `APP_COOKIE_SECURE=true`；
  反向代理还需正确传递 `Host`。
- **`port is already allocated`**：宿主机 8789 被占用。改
  `docker-compose.yml` 的 `127.0.0.1:8789:8080`（只改左边宿主机端口），
  或停掉占用进程。如果直接对外暴露该端口，`APP_ORIGIN` 也要跟着改。
- **CentOS/RHEL 上读不到挂载的 CA 文件**：SELinux 拦截 bind mount，
  给挂载加 `:z`。
- **服务器拉不到镜像**：确认 TCR 登录、命名空间和镜像名；离线环境可在
  本机 `docker save` 后 `docker load`，两边 CPU 架构必须一致。

## 本机开发仍可用 Docker MySQL

部署不含数据库，但本地开发想省事时仍可用仓库里的可选文件：

```bash
docker compose -f compose.dev.yaml up -d --wait db
```

它只启动 MySQL 8.4，不参与生产部署。已有自建 MySQL 时直接改
`backend/.env` 即可，不需要这个文件。

## 目录

```text
Dockerfile              单镜像：Go 编译 + frontend/dist
.dockerignore
docker-compose.yml      单容器编排（本地 build）
docker-compose.prod.yml TCR 镜像覆盖
docker-push.sh          本机构建并推送
docker-pull.sh          服务器拉取并重建
compose.dev.yaml        本地开发可选 MySQL（不参与部署）
```
