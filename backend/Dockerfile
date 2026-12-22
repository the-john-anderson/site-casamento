# check=error=true
FROM ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f AS uv

# As imagens oficiais vêm do espelho público da AWS: o Docker Hub limita downloads anônimos por IP.
FROM public.ecr.aws/docker/library/python:3.15.3-slim-trixie@sha256:614f36057c9e5cc2d5e0f537d9e6986170e27bc010d05aefe969ab3e11da9f5f AS python

FROM python AS build
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_PROGRESS=1 \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_PYTHON=/usr/local/bin/python3 \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /build
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev --no-install-project

# Imagem do container de backup. O script vem do contexto adicional "scripts" (ver docker-compose.yml).
FROM public.ecr.aws/docker/library/alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS backup
# A versão do sqlite acompanha a versão pinada do Alpine; fixar o "-rN" quebraria o build a cada correção.
# O "upgrade" traz as correções de segurança que saem antes de a imagem base ser refeita.
# hadolint ignore=DL3018
RUN apk upgrade --no-cache \
    && apk add --no-cache sqlite tzdata \
    && addgroup -g 10001 app \
    && adduser -D -H -u 10001 -G app app \
    && install -d -o app -g app -m 0700 /data /backups
# "scripts" é um contexto nomeado do BuildKit, que o hadolint não conhece.
# hadolint ignore=DL3022
COPY --from=scripts --chmod=0555 sqlite_backup.sh /usr/local/bin/sqlite_backup.sh
USER 10001:10001
CMD ["/usr/local/bin/sqlite_backup.sh"]

FROM python AS runtime
# As correções de segurança do Debian saem antes de a imagem base ser refeita.
# O pip não é usado em runtime: sem ele, há menos superfície de ataque.
RUN apt-get update \
    && apt-get upgrade --yes --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip uninstall --yes pip \
    && groupadd --gid 10001 app \
    && useradd --uid 10001 --gid app --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin app \
    && install --directory --owner app --group app --mode 0700 /data
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /srv
COPY --from=build /opt/venv /opt/venv
COPY data ./data
COPY app ./app
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --start-interval=1s --retries=4 \
    CMD ["python", "-c", "import urllib.request as r; r.urlopen('http://127.0.0.1:8000/api/ready', timeout=4).close()"]
# Um único worker: SQLite e SSE vivem no mesmo processo. O uvicorn não mexe no IP do cliente: quem lê os
# cabeçalhos do nginx é o app, e só de POKEMART_TRUSTED_PROXIES.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header", \
     "--no-proxy-headers", "--timeout-graceful-shutdown", "10"]
