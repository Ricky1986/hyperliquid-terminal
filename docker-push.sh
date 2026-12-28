#!/usr/bin/env bash
#
# 构建单镜像 hyperliquid-terminal 并推送到腾讯云容器镜像服务（TCR）。
#
# 用法（Git Bash，项目根目录）：
#   ./docker-push.sh
#
# 可选环境变量：
#   TCR_REGISTRY   镜像仓库地址，默认 ccr.ccs.tencentyun.com
#   TCR_NAMESPACE  命名空间，默认 keleiyun
#   TCR_USERNAME   腾讯云账号 ID，默认 100006360765（可用环境变量覆盖）
#   DOCKER_DESKTOP Docker Desktop 可执行文件路径；不设置时按常见位置查找
#   VITE_API_URL   前端请求后端的基址。单镜像同源部署留空即可（默认 /api）。
#   VITE_HL_NETWORK
#                  前端网络，默认 testnet。切 mainnet 时后端 HL_NETWORK 也要同步。
#   NPM_REGISTRY   前端依赖安装源，默认 https://registry.npmmirror.com。
#                  仅当 frontend/node_modules 不存在时才需要联网安装。
#
# 登录密码一律交互输入（不显示），不落盘、不进环境变量和命令历史。
# 密码留空则跳过登录，沿用本机 ~/.docker/config.json 里已有的凭据。

set -euo pipefail

REGISTRY="${TCR_REGISTRY:-ccr.ccs.tencentyun.com}"
NAMESPACE="${TCR_NAMESPACE:-keleiyun}"
TCR_USER="${TCR_USERNAME:-100006360765}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
LOCAL_IMAGE="hyperliquid-terminal:latest"
REMOTE_IMAGE="$REGISTRY/$NAMESPACE/hyperliquid-terminal:latest"
WAIT_SECONDS=180

cd "$(dirname "$0")"

log() { printf '\n==> %s\n' "$*"; }
die() { printf '错误：%s\n' "$*" >&2; exit 1; }

docker_ready() { docker info >/dev/null 2>&1; }

# 找不到 Docker Desktop 时给几个常见路径试一下。
find_docker_desktop() {
  if [[ -n "${DOCKER_DESKTOP:-}" ]]; then
    printf '%s' "$DOCKER_DESKTOP"
    return
  fi
  local candidates=(
    "/c/Program Files/Docker/Docker/Docker Desktop.exe"
    "/c/Program Files/Docker/Docker/Docker Desktop/Docker Desktop.exe"
  )
  # 用户级安装位置：LOCALAPPDATA 是 Windows 路径，转成 Git Bash 路径再判断。
  if [[ -n "${LOCALAPPDATA:-}" ]]; then
    local localappdata
    localappdata=$(cygpath -u "$LOCALAPPDATA" 2>/dev/null || true)
    if [[ -n "$localappdata" ]]; then
      candidates+=("$localappdata/Docker/Docker Desktop.exe")
      candidates+=("$localappdata/Programs/DockerDesktop/Docker Desktop.exe")
    fi
  fi
  local exe
  for exe in "${candidates[@]}"; do
    if [[ -f "$exe" ]]; then
      printf '%s' "$exe"
      return
    fi
  done
}

ensure_docker() {
  if docker_ready; then
    log "Docker 引擎已就绪"
    return
  fi

  local exe
  exe=$(find_docker_desktop)
  [[ -n "$exe" ]] || die "Docker 未运行，且没找到 Docker Desktop。请手动启动后重试，或用 DOCKER_DESKTOP 指定路径。"

  log "启动 Docker Desktop：$exe"
  "$exe" >/dev/null 2>&1 &

  local i
  for ((i = 0; i < WAIT_SECONDS / 3; i++)); do
    docker_ready && break
    sleep 3
  done
  docker_ready || die "等待 ${WAIT_SECONDS}s 后 Docker 引擎仍未就绪。"
  log "Docker 引擎已就绪"
}

login() {
  local password
  read -r -s -p "镜像仓库密码（留空跳过登录，沿用已有凭据）: " password
  echo

  if [[ -z "$password" ]]; then
    log "跳过登录，使用本机已有凭据"
    return
  fi

  log "登录 $REGISTRY（用户 $TCR_USER）"
  printf '%s' "$password" | docker login "$REGISTRY" --username "$TCR_USER" --password-stdin
}

build_frontend() {
  log "构建前端（frontend → dist）"

  if [[ ! -d frontend/node_modules ]]; then
    log "安装前端依赖（$NPM_REGISTRY）"
    (cd frontend && npm ci --no-audit --no-fund --registry="$NPM_REGISTRY")
  fi

  # 同源部署：VITE_API_URL=/api，前端请求 /api/... 相对路径。
  # 网络在构建时写死，切换网络必须重新构建。
  (
    cd frontend &&
      VITE_API_URL="${VITE_API_URL:-/api}" \
      VITE_HL_NETWORK="${VITE_HL_NETWORK:-testnet}" \
      npm run build
  )

  [[ -f frontend/dist/index.html ]] ||
    die "前端构建完成但没找到 frontend/dist/index.html，请检查上方 npm run build 的输出。"
}

main() {
  ensure_docker

  # compose 的 env_file 指向 backend/.env；构建只用到文件存在。
  # 新工作区先 cp backend/.env.example backend/.env，再按本地环境填写。
  [[ -f backend/.env ]] ||
    die "找不到 backend/.env。请先执行 cp backend/.env.example backend/.env 并填写本地配置。"

  build_frontend

  log "构建镜像 $LOCAL_IMAGE"
  docker compose -f docker-compose.yml build

  log "打标签 $LOCAL_IMAGE -> $REMOTE_IMAGE"
  docker tag "$LOCAL_IMAGE" "$REMOTE_IMAGE"

  login

  log "推送 $REMOTE_IMAGE"
  docker push "$REMOTE_IMAGE"

  log "完成"
}

main "$@"
