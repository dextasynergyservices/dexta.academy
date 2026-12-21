# Transport inventory v1

The generated REST contract lives in `openapi.json`. The shared package exports `createAcademyClient(origin)` and generated path and operation types. Pass the origin only. Paths include any version prefix. The current probes have no inputs, credentials, resource grants, state transitions or pagination requirements. Do not treat their public scope as a default for future endpoints.

Every response carries a server-generated `X-Request-Id`. Failures use the same value in `requestId`. Consumers localize stable codes and keep internal messages out of the UI. Readiness can return 503 during lifecycle changes. Liveness stays independent. Readiness probes PostgreSQL.

## Non-REST interfaces

The two health reads are public. Interactive documentation at /api/docs and JSON at /api/openapi.json are available only in development on loopback. Production exposes neither. Versioned operations require authenticated scoped access except invitation acceptance, which requires a valid token and challenge.

The [Phase 2 inventory](phase-2.md) covers Better Auth and signed Resend callbacks. WebSockets and GitHub callbacks remain future work.
