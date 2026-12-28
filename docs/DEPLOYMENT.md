# 部署与验证

## 本机 Testnet

项目默认使用 Testnet。启动步骤和命令见 [README](../README.md)。Vite 开发入口使用 localhost:5173，Go HTTP 服务默认绑定 127.0.0.1:8080。两者使用相同的浏览器站点，签名登录使用 SameSite=Strict 会话 Cookie。

独立 MySQL 先执行 database/001_initial.sql，再配置后端账户的数据库连接。推荐远程 MySQL 启用 TLS 并校验服务器身份。系统 CA 可用的实例在 DSN 使用 `tls=true`。私有 CA 实例将 PEM 文件放在服务账号可读的位置，并配置 `MYSQL_TLS_CA`。运行 `go run ./cmd/dbcheck` 检查 TLS 和库结构。生产应用账号只需业务表的 SELECT、INSERT、UPDATE、DELETE 权限，DDL 使用迁移账号执行。

## 容器单镜像部署

生产环境把前端构建产物和 Go API 打进同一个镜像，数据库为自建/外部 MySQL，不在 Compose 里。本机运行 `./docker-push.sh` 构建并推送到腾讯云 TCR，服务器运行 `./docker-pull.sh` 拉取并重建。Go 通过 `APP_STATIC_DIR` 托管静态文件，`/api` 未匹配路径仍返回 JSON 404。镜像内容、`backend/.env` 必填项、MySQL 授权、TLS 和反向代理配置见 [DOCKER.md](../DOCKER.md)。

## HTTPS 部署

1. 前端构建时设置 `VITE_API_URL=/api` 并显式设置 `VITE_HL_NETWORK=testnet`。用 `npm ci` 安装锁定版本，运行 `npm run build`。非容器部署发布 frontend/dist；容器部署由 `docker-push.sh` 打进镜像。
2. 从 backend 运行 `go build -trimpath -o hl-terminal ./cmd/server`。以独立低权限账号运行，设定 `HL_NETWORK=testnet`、`APP_ADDR=127.0.0.1:8080`、`APP_ORIGIN=https://你的终端域名` 和 `APP_COOKIE_SECURE=true`。通过服务的运行环境注入数据库凭证。设置 `APP_STATIC_DIR` 时由 Go 直接托管静态文件，不需要额外的静态站点。
3. 配置 HTTPS 反向代理。同一域名提供静态文件和 /api，SPA 路由回落到 index.html。容器部署整站转发到容器端口即可；非容器部署可按下方示例由 Nginx 托管静态文件。探针 /healthz 和 /readyz 可暴露给负载均衡器。Go 当前按直接 TCP 客户端 IP 限流，反向代理场景请在边缘按客户端 IP 设限，注意后端仍按代理地址共享额度。
4. 将 CSP 的 connect-src 限制在本站和当前 Hyperliquid API 主机的 HTTPS 与 WSS 地址。限制页面嵌入，生产 HTTPS 上启用 HSTS。

Nginx 站点段示例，证书配置由当前部署环境管理。

```nginx
root /srv/hl-terminal/frontend/dist;

location / {
    try_files $uri $uri/ /index.html;
}

location /assets/ {
    try_files $uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
}

location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    client_max_body_size 16k;
}
```

部署 Mainnet 时将两端网络同时改为 mainnet，重新构建 SPA，并将 CSP 更新为 `https://api.hyperliquid.xyz wss://api.hyperliquid.xyz`。

## 验证矩阵

| 命令 | 校验 |
| --- | --- |
| `npm run build`、`npm test` | 前端严格类型、生产构建、市场合并、精度、滑点和只减仓校验 |
| `npm run smoke:testnet` | 公开 Hyperliquid Testnet HTTP 和 WebSocket |
| `npm run smoke:browser` | 在新 Chrome 配置中运行生产 SPA，验证真实行情和关键界面交互。可通过 CHROME_PATH 指定 Chrome/Chromium |
| `go test ./...`、`go vet ./...`、`go build ./...` | 验签和后端代码的编译与检查 |
| `npm run smoke:session` | 对隔离测试库的 Go 服务执行真实签名和持久化。默认 127.0.0.1:18080/api/，可通过 HL_TEST_API 修改，脚本会创建一次性账号 |

签名登录集成测试使用一次性本地密钥，只向本机 API 发请求。账户和行情通过 Hyperliquid 公开端点读取。需要验证交易写接口时，请在 Testnet 中使用专用钱包并逐项确认签名，核对开放订单、成交及仓位状态。Testnet 资金通过 Hyperliquid 官方入口获取。[官方水龙头说明](https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/testnet-faucet)

## 运维

- `/healthz` 检查服务存活，`/readyz` 检查 MySQL 连通性。迁移与 API 集成应单独纳入部署验证。
- 当前业务统计基于已同步成交，分页覆盖受 Hyperliquid Info 的返回上限约束。资金费记录初始取最近 30 天。资产及仓位直接来自 Hyperliquid。
- API 日志含请求方法、路由模板、状态码和延迟。浏览器内代理签名密钥随刷新或断开清理。网络异常时使用订单 ID 或客户端订单 ID 查询写请求的执行结果。
