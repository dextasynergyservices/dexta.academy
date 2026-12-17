ARG NODE_IMAGE=node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f
ARG BUN_IMAGE=oven/bun:1.3.14-debian@sha256:9dba1a1b43ce28c9d7931bfc4eb00feb63b0114720a0277a8f939ae4dfc9db6f

FROM ${BUN_IMAGE} AS bun-bin
FROM ${NODE_IMAGE} AS workspace
WORKDIR /app
COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock bunfig.toml ./
# Bun checks workspace metadata against the single frozen lockfile.
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/email/package.json packages/email/

FROM workspace AS prod-deps
RUN bun install --frozen-lockfile --production --filter '@dexta/app-api' --filter '@dexta/pkg-*'

FROM workspace AS build
RUN bun install --frozen-lockfile --filter '@dexta/app-api' --filter '@dexta/pkg-*'
COPY tsconfig.json ./
COPY packages packages
RUN bun run build:packages

FROM build AS api-build
COPY apps/api apps/api
RUN bun run --filter @dexta/app-api build

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=prod-deps /app/ ./
COPY --from=api-build /app/apps/api/dist apps/api/dist
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/packages/db/dist packages/db/dist
COPY --from=build /app/packages/db/drizzle packages/db/drizzle
COPY --from=build /app/packages/email/dist packages/email/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--import", "./apps/api/dist/instrument.js", "apps/api/dist/main.js"]
