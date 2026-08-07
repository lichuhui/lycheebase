# LycheeBase app image
FROM docker.io/library/python:3.14-slim AS base
WORKDIR /app

# Install uv (the venv manager this project uses) + build deps for asyncpg
RUN pip install --no-cache-dir --index-url https://pypi.tuna.tsinghua.edu.cn/simple uv \
    && apt-get update && apt-get install -y --no-install-recommends \
        build-essential libpq-dev nodejs npm \
    && npm config set registry https://registry.npmmirror.com \
    && npm install -g pnpm@10 \
    && rm -rf /var/lib/apt/lists/*

# Install the project (deps + package) — uv handles the venv inside /app/.venv
COPY pyproject.toml uv.lock README.md ./
COPY lycheebase ./lycheebase
ENV UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple
RUN uv sync --frozen --no-dev
# Frontend views: install JS deps; dev server compiles SSR at runtime
COPY lycheebase/views ./lycheebase/views
RUN cd /app/lycheebase/views && pnpm install --config.confirmModulesPurge=false 2>/dev/null || true

ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 5006

# Default command overridden by docker-compose (binds 0.0.0.0 inside the container)
CMD ["uv", "run", "runserver", "--host", "127.0.0.1", "--port", "5006"]
