# Hyperliquid 终端开发规范

- 项目位于仓库的 hyperliquid-terminal 目录，其下包含 frontend、backend、database 和 docs。仓库已有的其他项目独立维护。
- 默认使用 Hyperliquid Testnet。网络必须显式校验，使用 Mainnet 需要设置环境变量。
- 自动化验证默认使用公开读取接口和本地测试。订单、转账、提现和代理授权等签名写请求须获得用户对具体操作的明确授权。
- 主钱包通过 EIP-1193 签名。Agent 私钥仅存在于当前页面内存，禁止外传和持久化。
- Hyperliquid 是账户资产、仓位及交易结果的权威来源。业务数据库仅保存用户配置和用于统计的交易记录。
- TypeScript 启用严格模式。金额以字符串和 Decimal 传递及计算。
- 使用官方协议或 SDK 类型。记录每个阶段的测试结果、待办事项和技术决策。
- 部署资产、日志和本机环境配置不得包含凭证。
