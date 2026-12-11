#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-7777}"
API_PORT="${API_PORT:-8000}"
export PATH="/root/.local/bin:$PATH"

echo "== 1. 패키지"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
command -v pnpm >/dev/null || npm install -g pnpm >/dev/null
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh

echo "== 2. 코드 갱신"
git -C "$APP_DIR" pull --ff-only || true

echo "== 3. 백엔드"
cd "$APP_DIR/backend"
[ -f .env ] || cp .env.example .env
[ -z "$(tail -c1 .env)" ] || echo >> .env
if [ -n "${BASE_PATH+x}" ]; then
  sed -i '/^BASE_PATH=/d' .env && echo "BASE_PATH=$BASE_PATH" >> .env
fi
BASE_PATH="$(grep -E '^BASE_PATH=' .env | cut -d= -f2- || true)"
BASE_PATH="${BASE_PATH%/}"
sed -i '/^APP_ENV=/d' .env && echo "APP_ENV=${APP_ENV:-prod}" >> .env
uv sync

echo "== 4. 프론트 빌드"
cd "$APP_DIR/web"
pnpm install --frozen-lockfile
export NEXT_PUBLIC_BASE_PATH="$BASE_PATH" API_ORIGIN="http://127.0.0.1:$API_PORT"
pnpm build
cp -r .next/static .next/standalone/.next/static
[ -d public ] && cp -r public .next/standalone/public

echo "== 5. systemd 서비스"
cat >/etc/systemd/system/crm.service <<UNIT
[Unit]
Description=PTK CRM Studio API (127.0.0.1:$API_PORT)
After=network-online.target

[Service]
WorkingDirectory=$APP_DIR/backend
ExecStart=/root/.local/bin/uv run uvicorn app.main:app --host 127.0.0.1 --port $API_PORT
Restart=always

[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/systemd/system/crm-web.service <<UNIT
[Unit]
Description=PTK CRM Studio web (port $PORT)
After=network-online.target crm.service

[Service]
WorkingDirectory=$APP_DIR/web/.next/standalone
Environment=NODE_ENV=production PORT=$PORT HOSTNAME=0.0.0.0 API_ORIGIN=http://127.0.0.1:$API_PORT NEXT_PUBLIC_BASE_PATH=$BASE_PATH
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable crm crm-web >/dev/null 2>&1
systemctl restart crm crm-web

sleep 4
if curl -fs "http://localhost:$PORT$BASE_PATH/api/health"; then
  echo
  echo "== 완료: http://$(hostname -I | awk '{print $1}'):$PORT$BASE_PATH/"
else
  echo "== 실패: journalctl -u crm -u crm-web -n 50 로 확인"
  exit 1
fi
