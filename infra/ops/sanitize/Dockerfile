# syntax=docker/dockerfile:1.7
# Continuous integration builds this image from the repository root on master.
# The workflow pushes the candidate untagged, then adds the sha- tag only
# after the local transform check. Do not pin a digest in this file.

# The pruner and build stages run on the builder's own architecture. That avoids Node
# crashing under QEMU when an ARM machine builds the linux/amd64 image. Dev dependencies
# used to compile may ship a native addon. The prod closure is checked after deploy.
# Only the runtime stage below is the target platform.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS pruner
RUN corepack enable && corepack prepare pnpm@11.1.1 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps apps
COPY packages packages
COPY infra infra
ENV CI=true
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm exec turbo prune @quiver/sanitize --docker

FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@11.1.1 --activate
WORKDIR /app
ENV CI=true
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY --from=pruner /app/out/full/ .
RUN pnpm exec turbo run build --filter=@quiver/sanitize
RUN pnpm --filter @quiver/sanitize deploy --prod --legacy /out
RUN if [ ! -f /out/dist/cli.js ]; then cp -a /app/infra/ops/sanitize/dist /out/dist; fi
RUN test -f /out/dist/cli.js
# Fail the image when the prod dependency closure contains a native addon.
RUN found="$(find /out \( -name '*.node' -o -name 'binding.gyp' \))"; \
    if [ -n "$found" ]; then printf '%s\n' "$found" >&2; echo 'native addon in the dependency closure' >&2; exit 1; fi

FROM node:24-bookworm-slim AS runtime
USER root
# RPM-GPG-KEY-mysql-2023 expired 2025-10-22. The 2025 file is that key renewed through 2027-10-23.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
  && curl -fsSL https://repo.mysql.com/RPM-GPG-KEY-mysql-2025 | gpg --dearmor -o /usr/share/keyrings/mysql.gpg \
  && echo "deb [signed-by=/usr/share/keyrings/mysql.gpg] https://repo.mysql.com/apt/debian bookworm mysql-8.0" > /etc/apt/sources.list.d/mysql.list \
  && apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends mysql-community-client \
  && mysqldump --version | grep -F '8.0.' \
  && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /opt/aws-rds && chmod 755 /opt/aws-rds
ADD --chmod=644 \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  /opt/aws-rds/global-bundle.pem

WORKDIR /opt/sanitize
COPY --from=build /out/ /opt/sanitize/
COPY infra/ops/sanitize/classification-map.yaml infra/ops/sanitize/expert-determination.yaml infra/ops/sanitize/determination-addendum-bad-values.md /opt/sanitize/
COPY infra/ops/sanitize/image-migrations.json infra/ops/sanitize/image-safe-columns.json /opt/sanitize/
COPY infra/ops/sanitize/census /opt/sanitize/census
ENV SANITIZE_MAP_PATH=/opt/sanitize/classification-map.yaml \
    SANITIZE_DETERMINATION_PATH=/opt/sanitize/expert-determination.yaml \
    SANITIZE_CENSUS_DIR=/opt/sanitize/census \
    SANITIZE_DATABASE=quiver \
    SANITIZE_DB_USER=quiver_admin \
    DB_SSL_CA_PATH=/opt/aws-rds/global-bundle.pem
ARG SANITIZE_COMMIT
RUN printf '%s\n' "${SANITIZE_COMMIT}" > /opt/sanitize/image-commit
ENV SANITIZE_COMMIT=${SANITIZE_COMMIT}
USER node
ENTRYPOINT ["node", "dist/cli.js"]
