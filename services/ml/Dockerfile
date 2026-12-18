# Build context: services/ml (see docker-compose.yml).

FROM ghcr.io/astral-sh/uv:0.13.9 AS uv

FROM python:3.13-slim AS build
COPY --from=uv /uv /usr/local/bin/uv
# The image's own Python, bytecode compiled at install, and files copied out of uv's cache.
ENV UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
WORKDIR /app
COPY pyproject.toml uv.lock .python-version ./
# The service's own dependencies only: no development or training tools.
RUN uv sync --locked --no-default-groups

# The runtime image has the same Python, the environment, the code and the models; not uv.
FROM python:3.13-slim
ENV PATH=/app/.venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY --from=build /app/.venv ./.venv
COPY app ./app
COPY models ./models
USER nobody
EXPOSE 4100
CMD ["uvicorn", "--factory", "app.main:create_app", "--host", "0.0.0.0", "--port", "4100"]
