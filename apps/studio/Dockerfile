# The studio service: FastAPI on Python 3.15, dependencies locked with uv.
#   docker build -t swg-gamemaster-studio apps/studio
FROM python:3.15-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY src ./src
RUN uv sync --locked --no-dev

FROM python:3.15-slim
RUN useradd --system --uid 10001 --no-create-home studio
WORKDIR /app
COPY --from=build /app /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER studio
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8090/studio/health', timeout=4).status == 200 else 1)"
CMD ["uvicorn", "studio.main:app", "--host", "0.0.0.0", "--port", "8090"]
