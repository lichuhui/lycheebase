# LycheeBase

A type-safe, Postgres-only Backend-as-a-Service (BaaS), rebuilt from scratch
from the SnackBase codebase. Stack: **Mountaineer** (web) + **Iceaxe**
(Postgres ORM) + **Waymark** (workflows), with ULID primary keys throughout.

> **Status: M0/M1 scaffold** — project base, configuration, health checks, and
> auth/multi-tenancy foundations. See the PRD (`LycheeBase 产品需求文档（PRD）.md`)
> for the full roadmap (M0–M6).

## Requirements

- Python 3.14, [uv](https://docs.astral.sh/uv/)
- Postgres 16 (local, or `docker compose up postgres`)
- Node 24 + pnpm (frontend: `lycheebase/views`)

## Quick start

```bash
# 1. Install backend deps (managed by uv)
uv sync

# 2. Configure environment
cp .env.example .env

# 3. Start Postgres (skip if you have a local one)
docker compose up -d postgres

# 4. Create the database and apply migrations
uv run createdb

# 5. Start the dev server (http://127.0.0.1:5006)
uv run runserver
```

### Frontend

```bash
cd lycheebase/views
pnpm install
pnpm lint      # Biome + oxlint
pnpm typecheck # tsc --noEmit
```

Mountaineer compiles the React views at runtime — no separate dev server.

## Health checks

| Endpoint | Meaning |
|----------|---------|
| `/health` | Basic liveness |
| `/ready`  | Readiness (add dependency probes as the app grows) |
| `/live`   | Liveness |

## CLI

| Command | Purpose |
|---------|---------|
| `uv run runserver` | Start the web server (dev auto-reload) |
| `uv run watch` | Alias for runserver with reload |
| `uv run createdb` | Create the Postgres DB if missing + apply migrations |
| `uv run migrate-generate -m "msg"` | Generate an Iceaxe migration |
| `uv run migrate-apply` | Apply pending migrations |
| `uv run migrate-rollback` | Roll back the last migration |
| `uv run ty check` | Static type check (zero errors required) |

## File storage providers (M8)

`STORAGE_PROVIDER` env selects where file binaries live:

- `db` (default) — Postgres `file.data` bytea column
- `local` — host disk under `LOCAL_STORAGE_DIR` (default `uploads/`), keyed
  `{account_id}/{file_id}`; the DB row keeps metadata only
- `s3` — S3-compatible bucket (`S3_BUCKET`, optional `S3_ENDPOINT_URL` for
  MinIO, credentials via `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` or the
  standard `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`); requires `boto3`

Upload size (10MB) and MIME checks apply on every provider.

## Podman (replaces Docker)

Requires podman + podman-compose (``uv tool install podman-compose``). The
compose file targets podman; images use fully-qualified names (short-name
resolution is disabled in rootless podman).

Required images (pull once):

- `ghcr.io/piercefreeman/autopg:pg18-latest` (Postgres 18)
- `docker.io/library/python:3.14-slim` (app image base)

Bring everything up (builds the app image with `--network host` for registry
access, starts postgres, then the app with idempotent migrations):

```bash
scripts/podman-up.sh
```

Then: http://127.0.0.1:5006 (SSR console) · `/health` `/ready` `/live` ·
`/api/v1/*` (BaaS API). The app container runs `migrate-apply || true` before
`runserver` so restarts are safe. Host port 5433 maps to container postgres
(5432 is the local dev Postgres).

Waymark worker: the bridge binds 127.0.0.1 only, so the worker container must
share the app's network namespace (`network_mode: service:app` in compose, or
`podman run --network container:lycheebase_app_1 ... lycheebase_app uv run
lycheebase workflow-worker`). Note: waymark 0.22's worker stream RPC is
UNIMPLEMENTED in the shipped bridge (alpha); workflow execution works via the
in-process path, so this only affects dedicated worker-pool scale-out.

## Docker

```bash
docker compose up --build   # postgres + app
```

Waymark workers are stubbed out in `docker-compose.yml` until M4/M6.

## Project layout

```
lycheebase/
  app.py          # AppController assembly
  config.py       # AppConfig (Mountaineer + Iceaxe + auth)
  main.py         # ASGI entrypoint (uvicorn target)
  cli.py          # Operational CLI
  models/         # Iceaxe TableBase models (ULID PKs)
  controllers/    # Mountaineer controllers (incl. headless health)
  services/       # Business logic (M2+)
  workflows/      # Waymark workflows (M4+)
  migrations/     # Iceaxe-generated SQL migrations
  views/          # React frontend (Biome + oxlint + tsc)
tests/            # pytest
```

## Milestone status

| Milestone | Scope | Status |
|-----------|-------|--------|
| M0 | Project base, config, health checks | ✅ |
| M1 | Auth & multi-tenancy foundations | 🚧 认证/租户注册/Argon2id ✅；OAuth/SAML 待做 |
| M2 | Dynamic collections, schema engine, full ULID rollout | ✅ 集合/记录引擎、27 字段类型、查询引擎、expand、批量、导出、公共集合匿名读；计算字段/规则引擎归 M3 |
| M3 | RLS, audit logging | ✅ 规则引擎(5 操作)、字段级可见性、PII 掩码、宏(含 5s 超时)、RLS、审计、组管理、计算字段 |
| M4 | Waymark-ified hooks/workflows/scheduling | 🚧 workflows/hooks/自定义端点/webhooks/调度(真实桥接验证) ✅；投递状态回写/崩溃恢复演练待做 |
| M5 | Unified frontend | 🚧 16 页（+Workflows/Configuration/Email Templates）+ 壳/UI kit ✅；Shadcn 化/TanStack 待做 |
| M6 | Extensions | 🚧 API Key 认证(读写) + 限流/安全头 + 文件存储 + SSE 实时事件 + Workers 观测 + 64 端点全量回归 ✅ |
