# Hyperliquid 交易终端

Vue 3、TypeScript、Gin 和 MySQL 8 构建的永续合约交易终端。默认使用 Hyperliquid Testnet，可在未连接钱包时查看真实行情。

## 本地启动

先进入 hyperliquid-terminal。需要 Node.js 24、Go 1.26.11 或可自动获取该工具链的 Go 环境，以及 MySQL 8。

1. **数据库**。从项目目录运行 `docker compose -f compose.dev.yaml up -d --wait db`（本地开发可选，生产部署不含数据库容器）。MySQL 8.4 监听 `127.0.0.1:3306`，首次初始化数据卷时自动执行迁移。新工作区先从根目录的 .env.example 创建 .env，设置数据库密码，并在 backend/.env 中使用相同的应用账号和密码。使用自建 MySQL 时，在业务库中执行 database/001_initial.sql。
2. **后端**。保留现有 backend/.env。本地配置尚未创建时，从 backend/.env.example 复制并填写数据库连接及前端来源。进入 backend 后运行 `go run ./cmd/dbcheck` 检查连接，然后运行 `go run ./cmd/server`。HTTP 探针为 `/healthz` 与 `/readyz`。
3. **前端**。进入 frontend，按需从 .env.example 建立 .env，运行 `npm ci` 和 `npm run dev`。浏览器打开 http://localhost:5173。公开行情可独立运行。

切换到 Mainnet 时，将前端和后端的网络变量都设为 mainnet，并重新构建前端。Agent 钱包密钥仅保存在当前页面内存。充值、提现和 Testnet 水龙头通过网络对应的官方页面办理。

## Docker 部署

生产环境用单镜像部署：前端构建产物和 Go API 在同一个容器里，MySQL 为自建/外部实例。本机运行 `./docker-push.sh` 构建并推送到腾讯云 TCR，服务器运行 `./docker-pull.sh` 拉取并重建。完整步骤见 [DOCKER.md](DOCKER.md)。

## 功能范围

- 默认永续 DEX 的真实行情、搜索、实时和历史 K 线、深度图与成交。
- EIP-1193 钱包连接、签名登录、可切换账户、Agent 管理、实时合约资产与仓位。
- 限价、带滑点保护的 IOC 市价机制、只减仓、Post Only、杠杆与保证金模式、止盈止损限价和仓位管理。
- 当前及历史委托、成交、资金费、修改普通挂单、单笔及批量撤单。
- MySQL 持久化用户、钱包绑定、配置、自选、交易账户与已同步成交统计。

## 开发验证

- 从 frontend 运行 `npm run build`、`npm test`、`npm run smoke:testnet` 或 `npm run smoke:browser`。
- 从 backend 运行 `go build ./...`、`go test ./...` 和 `go vet ./...`。
- 从项目目录运行 `docker compose -f compose.dev.yaml --env-file .env.example config --quiet` 校验本地数据库 Compose 配置。
- 钱包签名及业务持久化的隔离集成测试见部署文档。签名交易的实盘验证状态见开发进度。

[架构](docs/ARCHITECTURE.md) · [验证与进度](docs/PROGRESS.md) · [部署](docs/DEPLOYMENT.md) · [Docker 部署](DOCKER.md)
