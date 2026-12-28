# 架构

浏览器运行 Vue SPA。视图通过 Pinia 和交易所 Adapter 读行情和账户数据，Adapter 持有 Hyperliquid Info、WebSocket 和 Exchange 客户端。市场流直连 Hyperliquid，浏览器内钱包为交易签名。Gin API 只提供认证和业务数据服务，通过 GORM 访问 MySQL 8。

| 边界 | 数据与职责 |
| --- | --- |
| Hyperliquid | 公开市场行情、账户状态、仓位、撮合与交易结果 |
| 浏览器 | 钱包连接、用户确认、签名、行情订阅 |
| Gin / MySQL | 登录挑战、用户会话、账户关联、配置、自选和成交统计 |

## 安全与一致性

登录挑战包含地址、网络、来源和有效期，使用 EIP-191 验签和事务内一次性消费。服务端会话使用随机不透明令牌，数据库只存储令牌哈希。令牌哈希绑定后端的站点来源和交易网络。账户配置和已同步成交按交易网络隔离。账户切换或连接中断后，界面使用权威快照恢复。

签名交易由浏览器通过 SDK 直接提交。市价意图转换为有价格边界的 IOC。订单使用客户端 ID，传输异常时通过 Info API 查询该 ID。SDK 管理签名 nonce，写请求不自动重试。平仓和止盈止损订单使用 Reduce Only，并按签名账户校验交易目标。主钱包签名由注入的钱包完成，Agent 签名账户驻留当前页面内存。

MySQL 迁移独立执行，应用进程不执行 DDL。交易历史业务同步从 Hyperliquid Info API 拉取；数据库用成交时间、合约与成交 ID 等字段组成主键，以便重复同步。费用统计按币种分组。Go 服务记录路由模板、状态码和延迟，并限制会话、证明及同步接口的访问频率。

## 业务接口

| REST 路径 | 用途 |
| --- | --- |
| GET /api/config | 核对运行网络 |
| POST /api/auth/challenge | 下发一次性钱包证明 |
| POST /api/auth/session | 验证钱包签名并设置会话 Cookie |
| DELETE /api/auth/session | 注销 |
| GET、PATCH /api/me | 用户资料与绑定钱包 |
| POST /api/me/wallets/challenge、POST /api/me/wallets | 钱包绑定证明 |
| GET、PUT /api/me/preferences | 配置 |
| GET /api/me/favorites、PUT、DELETE /api/me/favorites/:symbol | 自选 |
| GET /api/me/accounts、PUT、DELETE /api/me/accounts/:address | 已保存交易账户 |
| POST /api/me/accounts/:address/fills/sync | 最近成交同步 |
| GET /api/me/accounts/:address/stats | 同步成交统计 |

## 协议依据

- [Hyperliquid API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api)
- [Hyperliquid TypeScript SDK](https://github.com/nktkas/hyperliquid)
