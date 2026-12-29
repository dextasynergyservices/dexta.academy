ARG NODE_IMAGE=node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
ARG BUN_IMAGE=oven/bun:1.3.14-alpine@sha256:5acc90a93e91ff07bf72aa90a7c9f0fa189765aec90b47bdbf2152d2196383c0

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
# Install runtime dependencies without auto-installing tooling peers such as Drizzle Kit.
RUN bun install --frozen-lockfile --production --omit peer --filter '@dexta/app-api' --filter '@dexta/pkg-*'

FROM workspace AS build
RUN bun install --frozen-lockfile --filter '@dexta/app-api' --filter '@dexta/pkg-*'
COPY tsconfig.json ./
COPY packages packages
RUN bun run build:packages

FROM build AS api-build
COPY apps/api apps/api
RUN bun run --filter @dexta/app-api build

FROM ${NODE_IMAGE} AS runtime
# The pinned Node image includes BusyBox r9. Keep the three related packages in sync.
RUN apk add --no-cache --upgrade 'busybox>=1.38.0-r13' 'busybox-binsh>=1.38.0-r13' 'ssl_client>=1.38.0-r13' \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=prod-deps /app/ ./
COPY --from=api-build /app/apps/api/fonts apps/api/fonts
COPY --from=api-build /app/apps/api/dist apps/api/dist
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/packages/db/dist packages/db/dist
COPY --from=build /app/packages/db/drizzle packages/db/drizzle
COPY --from=build /app/packages/email/dist packages/email/dist
USER node
RUN test ! -e node_modules/drizzle-kit && test ! -e node_modules/esbuild \
  && node --input-type=module -e "import '@dexta/pkg-email'; import '@dexta/pkg-db';"
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--import", "./apps/api/dist/instrument.js", "apps/api/dist/main.js"]
