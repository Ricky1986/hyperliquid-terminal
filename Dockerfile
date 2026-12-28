# 单镜像：前端构建产物 + Go 服务，最终只有一个容器。
#
# hl-terminal 进程同时提供：
#   /                前端静态文件（Vue SPA，未知路径回退到 index.html）
#   /api/...         REST API
#   /healthz         存活探针
#   /readyz          数据库连通性探针
#
# 前端在宿主机上先构建（docker-push.sh 会自动做）：
#   cd frontend && VITE_API_URL=/api VITE_HL_NETWORK=testnet npm run build
# 产物在 frontend/dist，镜像只负责复制，不在镜像里跑 npm。
# 直接 docker compose build 之前，先确认 frontend/dist/index.html 存在。
#
# 数据库不在镜像和 Compose 里：连接自建 MySQL，配置由 backend/.env 提供。
# 日常用 docker-push.sh 构建并推送到腾讯云 TCR。

# ── 后端：Go 静态二进制 ────────────────────────────────────────────────
FROM golang:1.26-alpine AS build

ENV CGO_ENABLED=0 GOTOOLCHAIN=auto
# 国内网络默认走 goproxy.cn；外网可用 --build-arg GOPROXY=... 覆盖
ARG GOPROXY=https://goproxy.cn,direct

WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN GOPROXY="$GOPROXY" go mod download
COPY backend/ ./
RUN go build -trimpath -ldflags="-s -w" -o /out/hl-terminal ./cmd/server

# ── 运行镜像 ───────────────────────────────────────────────────────────
FROM alpine:3.20

ENV TZ=Asia/Shanghai \
    APP_STATIC_DIR=/app/web

# ca-certificates：访问 Hyperliquid HTTPS/WSS；tzdata：日志时区
RUN apk add --no-cache ca-certificates tzdata \
    && adduser -D -H -s /sbin/nologin app

WORKDIR /app
COPY --from=build /out/hl-terminal /usr/local/bin/hl-terminal
COPY frontend/dist /app/web

USER app
EXPOSE 8080

# /healthz 不依赖数据库，数据库短暂不可达时容器保持 healthy，
# 连通性交给 /readyz 和外部负载均衡判断。
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1

# 监听地址、数据库、来源等由环境变量提供，没有命令行参数。
ENTRYPOINT ["/usr/local/bin/hl-terminal"]
