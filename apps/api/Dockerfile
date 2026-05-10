# syntax=docker/dockerfile:1.7
# API image: Node 24, pnpm 10, pruned monorepo via turbo, production deploy bundle.
# Build from repo root: docker build -f apps/api/Dockerfile .
# Context ignore rules: /.dockerignore at repo root (not under apps/api).

FROM node:24-bookworm-slim AS pruner
RUN corepack enable && corepack prepare pnpm@10.33.2 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps apps
COPY packages packages
ENV CI=true
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm exec turbo prune @quiver/api --docker

FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@10.33.2 --activate
WORKDIR /app
ENV CI=true
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY --from=pruner /app/out/full/ .
RUN pnpm exec turbo run build --filter=@quiver/api
RUN pnpm --filter @quiver/api deploy --prod --legacy /out
# `pnpm deploy` copies everything from apps/api into /out. Strip dev-only
# artefacts and test code so they don't ship in the production image.
RUN rm -rf /out/src \
    /out/.turbo \
    /out/.env.example \
    /out/Dockerfile \
    /out/vitest.config.ts \
    /out/vitest.integration.config.ts \
    /out/tsconfig.json \
    /out/docker-compose.test.yml \
    /out/README.md \
    2>/dev/null || true
RUN find /out/dist -type d \( -name __tests__ -o -name __mocks__ \) -prune -exec rm -rf {} + 2>/dev/null || true \
 && find /out/dist -type f \( -name '*.test.js' -o -name '*.test.js.map' -o -name '*.spec.js' -o -name '*.spec.js.map' \) -delete 2>/dev/null || true

FROM node:24-bookworm-slim AS runtime
RUN groupadd -r -g 10001 nodeapp && useradd -r -u 10001 -g nodeapp nodeapp

# Amazon RDS Global Root CA bundle. Aurora MySQL has require_secure_transport=ON
# (HIPAA hardening); mysql2 needs an explicit `ssl.ca` because Node's default
# trust store doesn't include the RDS-internal intermediates AWS uses to sign
# database server certs. The PEM is fetched at build time over TLS validated
# against the OS trust store, so the chain of trust starts from Debian's
# ca-certificates package — not from the bundle itself. The runtime path is
# referenced by DB_SSL_CA_PATH in apps/api/src/db/data-source.ts.
#
# Stored under /opt/ rather than /etc/ssl/ on purpose: ADD on /etc/ssl/ in
# BuildKit reset that directory's mode in a way that broke nodeapp's read
# access to /etc/ssl/openssl.cnf, which Node loads at startup ("OpenSSL
# configuration error: ... fopen(/etc/ssl/openssl.cnf, rb) Permission
# denied"). /opt/ is the conventional drop point for vendor data we own
# outright and avoids touching system trust paths.
#
# `mkdir -p` first (with explicit world-traverse mode) because BuildKit's
# ADD --chmod=644 only sets the destination *file* mode and creates any
# missing parent directories with a restrictive default that the non-root
# nodeapp user can't traverse into — second-order EACCES even on the
# correctly-permissioned file inside.
RUN mkdir -p /opt/aws-rds && chmod 755 /opt/aws-rds
ADD --chmod=644 \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  /opt/aws-rds/global-bundle.pem

WORKDIR /app
COPY --from=build --chown=nodeapp:nodeapp /out/ /app/
USER nodeapp
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
