#!/usr/bin/env bash
# LycheeBase dev server — frontend hot-rebuild (Mountaineer watch).
#
#   TSX/TS/JS 改动 → 自动重编译(~0.6s) → 浏览器手动刷新(F5) 看效果
#   CSS 改动    → 改完执行: rm -f lycheebase/views/_static/app_globals.css && touch lycheebase/views/app/layout.tsx
#   Python 改动 → 自动重启
#
# 验证 OK 后仍需 production build + 容器 build:
#   podman build --network host -t lycheebase_app .
set -euo pipefail
cd "$(dirname "$0")/.."
export UV_DEFAULT_INDEX=https://pypi.org/simple UV_PIP_DEFAULT_INDEX_URL=https://pypi.org/simple
# 连容器 postgres（宿主映射 5433），与生产同一数据源
export POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5433 POSTGRES_USER=lycheebase POSTGRES_PASSWORD=lycheebase POSTGRES_DB=lycheebase
exec uv run python -c "
from mountaineer.cli import handle_runserver
handle_runserver(
    package='lycheebase',
    webservice='lycheebase.main:app',
    webcontroller='lycheebase.main:controller',
    host='127.0.0.1',
    port=5013,
)
"
