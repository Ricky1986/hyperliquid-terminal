# 项目进度

更新于 2026-12-05。

| 阶段 | 验证状态 |
| --- | --- |
| 1 基础架构 | 前后端编译和单测通过，隔离 MySQL 8.4 迁移通过 |
| 2 行情与界面 | 真实 Testnet HTTP、WebSocket 及 Chrome 冒烟通过 |
| 3 钱包和账户 | Go 验签和 MySQL 登录集成、公开账户同步通过，真实钱包扩展交互及 Agent 链上操作待验证 |
| 4 下单和撤单 | 精度、滑点和 SDK 离线签名单测通过，Exchange 写接口待有资金 Testnet 钱包验证 |
| 5 仓位管理 | 公开仓位数据已接入，实际平仓与止盈止损待验证 |
| 6 订单和成交 | 公开订单、成交和账户 WebSocket 可读，非空订单、成交、资金费与部分成交行为待实测 |
| 7 后端业务 | 隔离 MySQL 8.4 会话、绑定、配置、自选、账户和统计通过 |
| 8 测试与部署 | Go 检查、npm 审计和浏览器冒烟通过，部署步骤已记录 |
| 9 单镜像部署 | Go 测试与构建、前端同源构建、单镜像本地运行通过；TCR 推送与服务器部署待执行 |

## Phase 1 和 Phase 2

- 项目位于 hyperliquid-terminal。实现 Vue、Vite、TypeScript、Pinia 与 Router，Gin、GORM、MySQL 配置和八张初始表。前后端默认 Testnet。
- 默认 DEX 的永续合约列表与搜索、行情指标、最近成交、订单簿、深度图及各官方 K 线周期通过真实公开接口读取。界面将 oraclePx 标为预言机价格。
- SDK 处理 WebSocket 心跳和重连。行情 Adapter 重新获取快照，合并 K 线及成交，并在切换交易对或周期时释放旧订阅。Chrome 强制断开 WebSocket 后验证了行情恢复，并验证 1440、1024、390 像素宽度。

## Phase 3

- 浏览器使用 EIP-1193 连接钱包，监听账户及链变化。账户资产和杠杆数据来自 Hyperliquid Info 和 WebSocket。钱包目录支持已绑定地址以及当前钱包的子账户。
- 一次性签名登录挑战与会话已在 MySQL 8.4 集成验证。覆盖签错钱包、签名重放、注销、用户资料和钱包绑定。后端目前按 EIP-191 恢复 EOA 地址。
- Agent 密钥保存在当前页面内存。充值与提现交由 Hyperliquid 官方界面，Testnet 提供水龙头入口。

## Phase 4 至 Phase 6

- 已接入 SDK 的订单、修改、取消和杠杆写路径，统一确认交易账户与网络。市场订单使用受价格边界保护的 IOC。Decimal 校验价格、数量、金额与滑点，发送结果未知时使用客户端 ID 查询。
- 已实现持仓、限价和市价平仓、全量及部分平仓、止盈止损限价和只减仓。止盈止损可单独指定触发价和限价。
- 已实现挂单、历史委托、历史成交、资金费及实时更新。成交均价和手续费只在已有成交数据覆盖相应数量时计算。资金费初始范围为 30 天。任意主动签名写操作均需账户授权。

## Phase 7

- 资料和配置按用户隔离，自选、交易账户与成交统计按网络隔离。已在隔离 MySQL 8.4.13 运行会话、配置、自选、账户、Testnet 空账户成交同步及统计集成。
- 已按要求切回 Docker Compose 的本地 MySQL 8.4.13。容器健康，后端读到全部 8 张迁移表，`/readyz` 返回就绪，`/api/config` 返回 Testnet。数据库连接配置保存在 Git 忽略的环境文件，端口绑定到回环地址。

## Phase 8

- Vite 生产构建及 11 个 Vitest 用例通过，包括 SDK 离线签名与 nonce 测试。真实 Testnet Info 和 WebSocket 冒烟覆盖市场读取及公开账户数据。
- Go 构建、单测、go vet 通过。依赖审计后更新至 Go 1.26.11、Vitest 5.1.2 和相应依赖补丁。npm audit 和 Go govulncheck 复扫均未发现漏洞。
- K 线模块和 Agent 密钥模块按需加载。行情列表、K 线、盘口和交易表单独立渲染。
- 启动说明、反向代理配置、迁移及验证命令见 [部署文档](DEPLOYMENT.md)。

## Phase 9

- 新增单镜像部署：Go 进程通过 `APP_STATIC_DIR` 托管 `frontend/dist`，SPA 未知路径回退 `index.html`，`/api` 未知路径保持 JSON 404，`/assets/` 长缓存、入口页 `no-cache`。
- 数据库移出容器：镜像和 Compose 只跑应用，MySQL 为自建/外部实例，连接与 TLS 由 `backend/.env` 配置。本地开发用的 MySQL Compose 文件改名为 `compose.dev.yaml`，不参与部署。
- 新增 `Dockerfile`、`.dockerignore`、`docker-compose.yml`、`docker-compose.prod.yml`、`docker-push.sh`、`docker-pull.sh` 和 [DOCKER.md](../DOCKER.md)。推送目标为腾讯云 TCR `ccr.ccs.tencentyun.com/keleiyun/hyperliquid-terminal:latest`。
- 验证：Go 测试、`go vet`、`go build` 通过；前端以 `VITE_API_URL=/api` 完成生产构建；本地构建镜像并启动容器，确认 `/` 与 SPA 回退返回 HTML、`/assets/` 带 immutable 缓存、`/healthz` 为 ok、`/api/config` 为 testnet、`/api/nope` 为 JSON 404、无数据库时 `/readyz` 返回 503、镜像健康检查为 healthy。两个 Compose 配置均通过 `config --quiet`。
- 待办：用 TCR 凭据执行 `docker-push.sh` 推送镜像；在服务器准备外部 MySQL、`backend/.env` 后执行 `docker-pull.sh` 做真实部署与登录集成验证。
