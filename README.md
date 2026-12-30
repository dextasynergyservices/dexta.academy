# DEXTA Academy

## Local startup

Start Docker Desktop or the Docker engine. Use Bun 1.3.14 and Node 26.15.1 on the host. From the repository root, install dependencies and hooks once.

```sh
bun install --frozen-lockfile
bunx --no-install lefthook install
```

Run `docker compose up` from the root for local PostgreSQL. In a second terminal run `bun run dev` from the root for the API at http://localhost:3000 and Vite at http://localhost:5173. The web client defaults to the local API in development. Set VITE_API_BASE_URL to override it.

Press Ctrl+C in the development terminal to stop both services. If you lose that terminal, run `bun run dev:stop` from the same checkout. This also handles separate `bun run dev:web` and `bun run dev:api` sessions. A second launch of an already managed service is refused before building. The stop command leaves Docker, other checkouts and manually started processes alone. Stop any legacy or directly launched Vite or Nest process from its own terminal.

PostgreSQL 17 listens on 127.0.0.1:5432. The local connection strings in `apps/api/.env.example` match Compose. Use only synthetic development data. To customize the development password, set DEXTA_LOCAL_DB_PASSWORD before first initialization and update both local connection strings. The named volume retains the database across `docker compose down`. Changing this variable later does not reset the stored password. Before starting the API, configure `apps/api/.env` and `apps/web/.env` from the adjacent examples. Set a unique random BETTER_AUTH_SECRET of at least 32 characters. Configure matching Turnstile keys when testing the live widget. Leave Resend disabled for synthetic fixtures.

Run `bun run db:target` from the repository root to check the migration target without opening a connection. If it reports an unexpected environment override, check the terminal's `DATABASE_DIRECT_URL` and any root-level environment files before proceeding.

`bun run db:migrate` uses the environment's `DATABASE_DIRECT_URL`, falling back to `apps/api/.env` for local development. The local seed uses the same configuration and rejects hosted databases. No separate `packages/db/.env` is needed. Keep the API runtime's `DATABASE_URL` and the migration URL pointed at the same database. For hosted deployments inject the direct URL only into the approved migration runner and run `node packages/db/dist/migrate.js` from the built image. Check the target before running migrations.

```sh
bun run db:migrate
bun run db:seed
bun run dev
```

Open [local sign-in](http://localhost:5173/login) with `learner@example.invalid` and the value of `DEV_SEED_PASSWORD` in the ignored file `packages/db/.env.seed`. Staff addresses use `mentor`, `evaluator`, `lead`, `admin` and `talent` at the same domain. All six accounts start verified. Rerunning the seed preserves existing passwords and MFA. Unenrolled staff fixtures can sign in with their password under the local conditions below. To test enrollment, set `DEV_REQUIRE_SEED_MFA=true` in `apps/api/.env` and restart the API. Once enrolled, an account still requires its authenticator. Store recovery codes privately.

Leave both Turnstile keys empty to sign in with these fixtures in development. The API requires a direct loopback connection, localhost or loopback origins and a local `dexta` database. Other accounts and protected flows still require Turnstile. No email is sent for seeded sign-in. Keep `VITE_WORKSPACE_PREVIEW` disabled for real sessions.

Use Access as admin or Cohorts as lead for CSV previews and invitations. Use Projects as learner for files and Reviews as admin for quarantine.

Stop the host apps with Ctrl+C and the database with `docker compose down`. For an isolated API image check with the host API stopped, explicitly run `docker compose up --build api`. Stop it with `docker compose stop api`.

The root bun.lock is the only dependency lockfile. Use exact Bun installs in the intended workspace. Lefthook checks staged formatting and lint plus the full workspace typecheck before commit. It leaves staged files unchanged. Run `bun run format:fix` or `bun run lint:fix` intentionally and inspect edits.

## Phase 1 preview

Set VITE_WORKSPACE_PREVIEW=true in local web development to open the synthetic learner dashboard. Choose the role control in the header for each of the six shells and state previews. Use Profile to switch tracks. Search pages via Ctrl/Cmd+K. Preferences persist theme and language. French is available for development review only. The lesson preview keeps practice reflections in a separate local demo scope. Use synthetic text only.

By default the client opens sign-in. Private workspaces check the current session and grants. The PWA caches the static shell and versioned assets only. Close all app tabs to activate a waiting update. Signing in and signing out clear local drafts.

## Workspaces and contracts

- apps/web owns React, TanStack Router, UI and localized route features. Vite generates src/routeTree.gen.ts. Regenerate after route changes and commit the resulting tree.
- apps/api owns the HTTP boundary, telemetry and health module. Use an exact WEB_ORIGIN and keep TRUST_PROXY_HOPS at zero unless the trusted ingress chain is known. The development API exposes /api/docs and /api/openapi.json on loopback only. Production disables both.
- packages/contracts contains browser-safe Zod contracts and generated OpenAPI types. After API changes, run `bun run api:generate`, review and stage both `docs/api/openapi.json` and `packages/contracts/src/openapi.gen.ts`, then run `bun run api:check`.
- packages/db and packages/email are server-only. Run migrations explicitly before readiness checks.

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

Production uses the Dockerfile for the Render API and managed Neon PostgreSQL with separate pooled runtime and direct migration URLs. Local Compose credentials are development-only. The host build `bun run build` produces static web artifacts in `apps/web/dist` for Render. /health/live is independent of data services. /health/ready checks the application lifecycle and queries the profiles table through the bounded pool.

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

## Frontend verification

Use the existing development preview flag to open /app/catalog locally. It exercises typography, form validation, settings, feedback and skeletons. Playwright runs independently on port 5199 and records synthetic screenshots under docs/evidence/v15. Keep evidence private. Production builds exclude the fixture switcher and catalog.

Route modules under apps/web/src/routes compose feature screens. Keep shared primitives under components/ui, translated copy under feature locales and server operations behind the typed client. The API owns authorization and persistence. Map each change to the original task, requirement and applicable UI IDs in the [engineering template](.github/ISSUE_TEMPLATE/engineering.md).
