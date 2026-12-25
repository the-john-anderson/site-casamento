# check=error=true
# As imagens oficiais vêm do espelho público da AWS: o Docker Hub limita downloads anônimos por IP.
FROM public.ecr.aws/docker/library/node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
ENV CI=1 \
    HUSKY=0 \
    NG_CLI_ANALYTICS=false \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /build
COPY package.json package-lock.json .npmrc ./
# O script "prepare" (hooks do Git) precisa existir durante o npm ci.
COPY scripts ./scripts
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
# Origem pública do site (metatags Open Graph) e identidade do controlador (/privacidade e /termos).
ARG SITE_URL=http://127.0.0.1:8080
ARG LEGAL_CONTROLLER_NAME=
ARG LEGAL_CONTROLLER_DOCUMENT=
ARG LEGAL_CONTACT_EMAIL=
RUN SITE_URL="$SITE_URL" \
    LEGAL_CONTROLLER_NAME="$LEGAL_CONTROLLER_NAME" \
    LEGAL_CONTROLLER_DOCUMENT="$LEGAL_CONTROLLER_DOCUMENT" \
    LEGAL_CONTACT_EMAIL="$LEGAL_CONTACT_EMAIL" \
    npm run build \
    && mkdir /out \
    && cp -a dist/poke-mart/browser /out/html \
    && node nginx/csp.mjs /out/html /out/csp.conf \
    && find /out -type d -exec chmod 0755 {} + \
    && find /out -type f -exec chmod 0644 {} +

# nginx oficial (ramo estável) rodando sem root. A imagem nginx-unprivileged está versões atrás desta.
FROM public.ecr.aws/docker/library/nginx:1.30.9-alpine-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682 AS runtime
# As correções de segurança do Alpine saem antes de a imagem base ser refeita.
RUN apk upgrade --no-cache \
    && rm -rf /usr/share/nginx/html /etc/nginx/conf.d /docker-entrypoint.d /docker-entrypoint.sh
COPY --chmod=0444 nginx/nginx.conf nginx/proxy.conf nginx/security-headers.conf /etc/nginx/
COPY --from=build /out/csp.conf /etc/nginx/csp.conf
COPY --from=build /out/html /usr/share/nginx/html
USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --start-interval=1s --retries=4 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
