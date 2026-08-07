#!/usr/bin/env bash
# LycheeBase podman bring-up (docker-compose.yml works via podman-compose for
# postgres; the app image needs --network host to reach the TUNA mirror, so it
# is built with plain podman and run explicitly).
set -euo pipefail

cd "$(dirname "$0")/.."

POSTGRES_PORT="${POSTGRES_PORT:-5433}"   # host 5432 is the local dev Postgres
APP_PORT="${APP_PORT:-5006}"
PASSWORD="${POSTGRES_PASSWORD:-lycheebase}"
APP_IMAGE="${APP_IMAGE:-localhost/lycheebase_app}"

echo "==> building app image (network host for registry access)"
podman build --network host -t "$APP_IMAGE" .

echo "==> starting postgres via podman-compose"
podman-compose -f docker-compose.yml up -d postgres

echo "==> waiting for postgres health"
for _ in $(seq 1 30); do
  if podman inspect --format "{{.State.Health.Status}}" lycheebase_postgres_1 2>/dev/null | grep -q healthy; then
    break
  fi
  sleep 2
done

echo "==> starting app container"
podman rm -f lycheebase_app_1 >/dev/null 2>&1 || true
podman run -d --name lycheebase_app_1 \
  --network lycheebase_default \
  -p "${APP_PORT}:5006" \
  -e ENVIRONMENT=development \
  -e POSTGRES_HOST=lycheebase_postgres_1 \
  -e POSTGRES_PORT=5432 \
  -e POSTGRES_USER=lycheebase \
  -e POSTGRES_PASSWORD="$PASSWORD" \
  -e POSTGRES_DB=lycheebase \
  -e API_SECRET_KEY="${API_SECRET_KEY:-dev-secret-change-me}" \
  -e WAYMARK_DATABASE_URL="postgresql://lycheebase:${PASSWORD}@lycheebase_postgres_1:5432/lycheebase" \
  -e WAYMARK_USER_MODULE=lycheebase.workflows \
  "$APP_IMAGE" \
  sh -c "uv run migrate-apply || true && uv run runserver --host 0.0.0.0 --port 5006" >/dev/null

echo "==> app starting on http://127.0.0.1:${APP_PORT} (health + API ready; SSR compiles on first hit)"
