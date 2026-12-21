# Identity and provider operations

## Local verification and recovery

Start with the [root setup](../../README.md). Review migration SQL and metadata in packages/db/drizzle. Use `bun run db:generate` after schema changes. When Better Auth or its plugins change, run the following in apps/api and review the diff before generating SQL.

```sh
bunx --no-install auth generate --config ./auth.schema.ts --adapter drizzle --dialect postgresql --output ../../packages/db/src/schema/auth.ts --yes
```

Use separate Neon projects or branches and credentials for development, staging and production. Only the migration job receives DATABASE_DIRECT_URL. Apply reviewed migrations using the owner, create a separate non-owner dexta_runtime login and apply packages/db/runtime-role.sql. Use its pooled URL for the API. The Compose example uses the local owner for convenience. Keep pool size at five per replica and budget capacity before scaling.

Before rollout, snapshot the target and record the restore point. Apply on a disposable clone first. Check migration history, readiness, scoped grants, audit writes and a synthetic sign-in. If verification fails, stop writes, preserve evidence and restore to a separate branch. Compare data and grants before switching the API and compatible app version. Reconcile later writes and suppress duplicate outbox sends before resuming. Rehearse with the operator before release.

For local integration use a disposable PostgreSQL 17 database named dexta_test on 127.0.0.1. Set NODE_ENV=test, migrate, apply the runtime grants, then seed using owner credentials. Export DATABASE_URL for the restricted login, a fresh random BETTER_AUTH_SECRET and local WEB_ORIGIN and BETTER_AUTH_URL. Leave provider keys unset. Run `bun run --filter @dexta/app-api test:e2e` and confirm the identity workflow executed. It skips outside the isolated setup. Destroy the disposable instance afterwards.

## Identity

The browser sends credentialed JSON POSTs with the configured Origin to /api/auth. The Nest adapter forwards only sign-in/email, request-password-reset, reset-password, send-verification-email, verify-email, two-factor/enable, two-factor/verify-totp, two-factor/verify-backup-code, sign-out and revoke-other-sessions. Verification forwards a token to the internal GET handler. Links carry secrets in fragments. Public sign-up is disabled. Turnstile actions are login, reset, verify and invite. Check the exact deployed hostname and replay denial in staging.

See [OpenAPI](openapi.json) for /api/v1. CSV uses unquoted email,role,scope rows with a UUID scope and at most 100 records. A preview grants no access. Commit each valid row with a stable idempotency key. The 48-hour invitation is email-bound. Resend rotates its hash. Existing users sign in before accepting another scope. Staff must prove MFA for the current session. The only exception is an unenrolled staff fixture on a direct loopback development connection to the local dexta database with Turnstile unset. The server matches the seeded ID, address and fixture policy and still filters active grants. This exception never records an MFA proof. Set `DEV_REQUIRE_SEED_MFA=true` locally and restart the API to test enrollment. Recovery uses a one-time backup code. Talent access is separate from course access.

## Private files

Keep the R2 bucket private. Use a bucket-scoped credential only on the API. Apply an exact origin for each deployment, replacing the local example.

```json
[
	{
		"AllowedOrigins": ["http://localhost:5173"],
		"AllowedMethods": ["PUT"],
		"AllowedHeaders": ["Content-Type", "If-None-Match", "x-amz-meta-sha256"],
		"MaxAgeSeconds": 300
	}
]
```

Only the owner with an active learner grant can request a five-minute single-write PUT. The client sends the original file directly to R2. Supported formats are PDF, PNG, JPEG and WebP. The default ceiling is 25,000,000 bytes per file and 250,000,000 bytes per user across scopes. Pending uploads reserve quota. Completion compares HEAD metadata and size. A mismatch rejects the file. A match enters quarantine because metadata alone cannot establish the actual contents.

An MFA-verified admin other than the uploader must inspect the keyed object using a separate isolated review environment with read-only storage access. Never open untrusted content in the application or on the API host. On that workstation run `node apps/api/scripts/inspect-file.mjs <path>` to compute SHA-256 and detect the file signature. This utility cannot establish safety. Inspect content with approved isolated tools, reject unsafe or uncertain files and record the result and reason. Approval requires a matching digest and format. The app only offers attachment downloads for ready objects through a 60-second signed GET. Cleanup targets unreferenced pending and rejected objects after 24 hours. Scheduling remains separate.

Verify PUT preflight, header enforcement, overwrite rejection, actual size, quarantine, independent inspection and signed download expiry in an isolated bucket before release.

## Delivery

A business transaction enqueues a versioned email with an encrypted link. Keep the auth secret stable until pending mail has drained. Dispatch runs after commit and at startup. Check pending, failed and suppressed rows without exporting sealed links. Retries use the outbox UUID for provider idempotency and stop after eight claims. Investigate failed rows and confirm provider state before replay. Synthetic @example.invalid addresses never leave the application.

Verify the sending domain and DNS separately. Configure RESEND_FROM, RESEND_API_KEY and RESEND_WEBHOOK_SECRET. Subscribe /api/webhooks/resend to email.bounced and email.complained. The endpoint verifies the raw payload with Svix headers, deduplicates by event ID and suppresses further delivery. Confirm staging delivery, retries and callback handling with approved test recipients only.

## Frontend coverage revision

Apply migration 0002 and refresh runtime-role.sql before running the updated API. The migration adds a nullable profile theme and a table of digests of consumed email verification tokens. Retain these records during application rollback to preserve replay protection. No fixture reset is required.

GET /api/v1/access accepts kind=invitations or kind=grants. Pass the next UUID as after to read another 20 records. Leads see assigned scopes, learner invitations and staff assignments in those scopes. Admins manage grants. The response contains no candidate notes, support requests or invitation secrets. Role choices use the same scope checks as server writes. Only the signed-in account can change its theme, approved locale and timezone through PATCH /api/v1/me.

To preview the French email dictionary locally append fr after the synthetic recipient argument of mail:preview. Live email stays in the approved English locale.

## Scoped suspension and provider checks · December 2026

Migration 0003 adds nullable role_grants.suspended_at and a learner-only constraint. Apply it before deploying the new API. An old API would ignore suspensions. Keep access closed during rollback until an equivalent enforcement check is active. Do not drop suspension data or audit records.

In Cohorts, a lead opens Current access and selects the learner assignment. POST /api/v1/roles/grants/{id}/suspend requires an MFA-verified lead assigned to that exact cohort-track, a different learner and a reason. The transaction locks the grant, sets the suspension and records one audit event. Retries preserve the original decision. Subsequent requests exclude this grant, including file access. Other memberships and sessions remain valid. Duplicate invitations cannot recreate the same membership. An administrator can suspend the entire account through POST /api/v1/members/{id}/suspend. It disables the profile and invalidates sessions. Reinstatement belongs to Phase 3. Signed URLs issued before a suspension can remain usable until their short expiry.

Use the [local CORS policy](r2-cors.local.json) only for temporary development. Run the following checks from the root with apps/api/.env configured. The first makes two unsigned preflight requests. The second needs a built API and explicit authorization for a temporary synthetic PNG. It checks metadata, overwrite rejection, unsigned denial, signed download integrity, expiry and cleanup. It does not change CORS or enumerate other objects.

```sh
node --env-file=apps/api/.env apps/api/scripts/check-cors.mjs
node --env-file=apps/api/.env apps/api/scripts/verify-r2.mjs --synthetic-object
```

At cutover remove localhost, use only the approved HTTPS web origin in production, replace temporary storage credentials and separate development storage. Keep the production Neon endpoints outside local runtime configuration. The pooled endpoint belongs in DATABASE_URL and the direct migration endpoint in DATABASE_DIRECT_URL. Configure Turnstile and verify the actual hostname before opening sign-in. Verify Resend DNS, sending and signed callbacks before inviting real users. Never rely on queued messages as proof of delivery.
