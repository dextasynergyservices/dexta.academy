# DEXTA Academy

## Local startup

Start Docker Desktop or the Docker engine. Use Bun 1.3.14 and Node 26.15.0 on the host. From the repository root, install dependencies and hooks once.

```sh
bun install --frozen-lockfile
bunx --no-install lefthook install
```

Run `docker compose up` from the root for local PostgreSQL. In a second terminal run `bun run dev` from the root for the API at http://localhost:3000 and Vite at http://localhost:5173. The web client defaults to the local API in development. Set VITE_API_BASE_URL to override it.

PostgreSQL 17 listens on 127.0.0.1:5432. The local connection strings in `apps/api/.env.example` match Compose. Use only synthetic development data. To customize the development password, set DEXTA_LOCAL_DB_PASSWORD before first initialization and update both local connection strings. The named volume retains the database across `docker compose down`. Changing this variable later does not reset the stored password. Application database access and migrations are Phase 2 work.

Stop the host apps with Ctrl+C and the database with `docker compose down`. For an isolated API image check with the host API stopped, explicitly run `docker compose up --build api`. Stop it with `docker compose stop api`.

The root bun.lock is the only dependency lockfile. Use exact Bun installs in the intended workspace. Lefthook checks staged formatting and lint plus the full workspace typecheck before commit. It leaves staged files unchanged. Run `bun run format:fix` or `bun run lint:fix` intentionally and inspect edits.

## Phase 1 preview

Development opens the synthetic learner dashboard. Choose the role control in the header for each of the six shells and state previews. Use Profile to switch tracks. Search pages via Ctrl/Cmd+K. Preferences persist theme and language. French is available for development review only. The lesson preview keeps practice reflections in a separate local demo scope. Use synthetic text only.

Production serves an invitation-only placeholder and restricts workspace routes until server authorization is available. There is no sign-in or durable learning service in Phase 1. The PWA caches the static shell and versioned assets only. Close all app tabs to activate a waiting update. Clear scoped drafts when an account or enrollment changes in Phase 2.

## Workspaces and contracts

- apps/web owns React, TanStack Router, UI and localized route features. Vite generates src/routeTree.gen.ts. Regenerate after route changes and commit the resulting tree.
- apps/api owns the HTTP boundary, telemetry and health module. Use an exact WEB_ORIGIN and keep TRUST_PROXY_HOPS at zero unless the trusted ingress chain is known. The development API exposes /api/docs and /api/openapi.json on loopback only. Production disables both.
- packages/contracts contains browser-safe Zod contracts and generated OpenAPI types. After API changes, run `bun run api:generate`, review and stage both `docs/api/openapi.json` and `packages/contracts/src/openapi.gen.ts`, then run `bun run api:check`.
- packages/db and packages/email are server-only. Migrations, real email delivery, authentication and persistent data belong to Phase 2.

## Verification

PRs targeting `main` or `develop` run two independent jobs. **Quality** checks the frozen install, Biome, types, API contracts, locales and application builds. **Security** builds the production API image, uploads its SPDX SBOM and scans the repository and image for vulnerabilities and secrets with Trivy.

Compose and test suites run locally. Run the following checks and record evidence before review.

```sh
bun run format
bun run lint
bun run typecheck
bun run api:check
bun run locale:check
bun run build
bun run test
bun run --filter @dexta/app-api test:e2e
bun run test:e2e
```

The last command needs Playwright Chromium. Install a matching browser with `bunx playwright install chromium` in apps/web when necessary. For PWA verification build first, run the Vite preview, load /login, wait for service worker activation and reload offline. Verify the shell renders and that no APIs, personal data or authenticated responses appear in Cache Storage.

## Operations

Production uses the Dockerfile for the Render API and managed Neon PostgreSQL with separate pooled runtime and direct migration URLs. Local Compose credentials are development-only. The host build `bun run build` produces static web artifacts in `apps/web/dist` for Render. /health/live is independent of data services. /health/ready currently covers application startup only. Add a bounded database check during Phase 2.

Use JSON stdout in production and pino-pretty during host development. Correlate requests with X-Request-Id. Avoid bodies, credentials, personal data and raw URLs in logs. Configure separate staging web and API Sentry projects and release SHAs using each app's example variables. Never put upload credentials in VITE_ variables. Only a trusted release build may supply SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT. Upload API maps from apps/api with `bun run sentry:maps` and matching SENTRY_RELEASE. The web plugin uploads hidden maps and removes them from dist when configured.

Before promotion, use controlled synthetic errors to confirm one event in each project, source mapping, redaction, releases, alert routing, retention and sampling budget. Investigate sustained errors via the release and request identifiers. Pause promotion on sensitive telemetry, a failing health check or a material regression. Record the responder and review rollback against the last approved artifact. No automatic deployment is configured.

### Phase 1 verification

- Run `bun run build` before `bun run test:e2e`. Playwright uses ports 5199 and 5200. The production PWA check reads the built service worker, loads the sign-in page offline, checks restricted navigation and inspects every cached URL. Without a built worker the production check is skipped.
- `bun run api:check` regenerates the specification and client types, fails on drift and runs `bun run api:lint` for Spectral, policy and import checks. On PRs it compares the contract with the target commit supplied in `BASE_SHA`. A missing commit fails the check. The first PR introducing the specification skips only the comparison.
- For a local compatibility check, set `CONTRACT_BASE` to a previous OpenAPI JSON file or `BASE_SHA` to a full local commit SHA. Without either, local checks skip compatibility comparison. oasdiff rejects error-level breaking changes and allows documentation edits and new endpoints. Changes to existing operation IDs or DEXTA policy metadata are gated separately.
- Preview drafts are local only. The timestamp records a successful IndexedDB write. Reconnection does not imply a server acknowledgement. Call `purgeDrafts()` on logout or account change and clear the relevant scope on revocation or version invalidation when those flows are introduced.
- Both monitoring clients use a 5% trace sample, drop breadcrumbs and span lists and allow only selected exception and trace fields. No replay is configured. Leave DSNs empty during development. The monitoring unit tests replace the transport and do not verify delivery.

For staging, record the project owner, monthly error and trace allowances, current usage, retention, alert recipient and escalation path before enabling collection. These values depend on the selected account and remain unconfirmed. Estimate trace use from eligible requests and navigations multiplied by 0.05, then verify against actual billed units. Reduce sampling or disable tracing if the forecast exceeds the approved allowance. Keep secrets in the release environment.

Use separate staging projects for API and web with the same release SHA. Configure issue alerts for regressions and sustained errors. Trigger one controlled synthetic exception per app in an isolated staging session, then check the release, original source location, sanitized payload, API request ID and recipient acknowledgement. Record results without personal data. If an event exposes sensitive data, disable the affected DSN and investigate before restoring it.
