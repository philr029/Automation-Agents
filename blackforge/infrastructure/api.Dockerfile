# Build from the blackforge/ folder: docker build -f infrastructure/api.Dockerfile .
FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never
WORKDIR /app/apps/api
COPY apps/api/pyproject.toml apps/api/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.13-slim
# File parsing relies on per-process limits, which Linux ignores for root.
RUN useradd --uid 10001 --create-home blackforge && mkdir -p /data && chown blackforge /data
WORKDIR /app/apps/api
COPY --from=build /app/apps/api/.venv .venv
COPY apps/api/blackforge blackforge
COPY database /app/database
COPY packages/content /app/packages/content
ENV PATH=/app/apps/api/.venv/bin:$PATH PYTHONPATH=/app/apps/api PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 BF_STORAGE_DIR=/data PORT=8000
USER 10001
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn blackforge.main:app --host 0.0.0.0 --port \"$PORT\" --no-access-log --no-server-header"]
