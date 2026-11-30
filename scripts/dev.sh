#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_PID=""

cleanup() {
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo ""
    echo ">>> Đang dừng Backend (PID $BACKEND_PID)..."
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup INT TERM EXIT

cd "$ROOT_DIR"

echo ">>> [1/4] Khởi động Database PostgreSQL (:5432)..."
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  docker stop tripper_backend tripper_frontend >/dev/null 2>&1 || true
  docker compose up -d db
  for _ in $(seq 1 30); do
    if docker exec tripper_db pg_isready -U postgres -d tripper >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
else
  echo "    (Không dùng Docker — giả định PostgreSQL local đã chạy sẵn ở localhost:5432/tripper)"
fi

echo ">>> [2/4] Chạy Alembic migration & kiểm tra bảng quán (pois)..."
cd "$ROOT_DIR/backend"
poetry run alembic upgrade head
poetry run python -m app.repositories.poi_repo

if [[ "${SEED_DEMO:-false}" == "true" || "${SEED_DEMO:-0}" == "1" ]]; then
  echo ">>> Đang nạp phòng mẫu TRIP08..."
  poetry run python -m app.core.seed
fi

echo ">>> [3/4] Khởi động Backend FastAPI (:8000)..."
poetry run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!

echo ">>> [4/4] Khởi động Frontend Vite (:5173)..."
echo "    Frontend : http://localhost:5173"
echo "    Backend  : http://localhost:8000/docs"
echo "    Nhấn Ctrl + C để dừng cả Frontend và Backend."
cd "$ROOT_DIR/frontend"
VITE_ENABLE_MOCK=false VITE_BACKEND_URL=http://localhost:8000 npm run dev -- --host 0.0.0.0 --port 5173
