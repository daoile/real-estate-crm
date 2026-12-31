# SPDX-License-Identifier: AGPL-3.0-or-later
# The CRM with its built pages. Everything it keeps is in the volume /data. `docker compose up -d` builds and starts it.
FROM node:22-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts

FROM base AS build
RUN pnpm install --frozen-lockfile && pnpm build && rm -rf apps/web/.next/cache

FROM base
RUN pnpm install --prod --frozen-lockfile && pnpm store prune && rm -rf /root/.cache /root/.local/share/pnpm
COPY --from=build /app/packages/crm-core/dist ./packages/crm-core/dist
COPY --from=build --chown=node:node /app/apps/web/.next ./apps/web/.next
COPY LICENSE THIRD_PARTY_LICENCES.md PHOTOS.md ./
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 PORT=3000
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "scripts/start.mjs"]
