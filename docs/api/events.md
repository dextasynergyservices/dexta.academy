# Transport inventory v1

The generated REST contract lives in `openapi.json`. The shared package exports `createAcademyClient(origin)` and generated path and operation types. Pass the origin only. Paths include any version prefix. The current probes have no inputs, credentials, resource grants, state transitions or pagination requirements. Do not treat their public scope as a default for future endpoints.

Every response carries a server-generated `X-Request-Id`. Failures use the same value in `requestId`. Consumers localize stable codes and keep internal messages out of the UI. Readiness can return 503 during lifecycle changes. Liveness stays independent. Neither reads the database in Phase 1.

## Non-REST interfaces

The two health reads are public. Interactive documentation at /api/docs and JSON at /api/openapi.json are available only in development on loopback. Production exposes neither. There are no application mutations, auth endpoints, webhooks or WebSocket listeners in Phase 1.

Phase 2 will document the Better Auth mount, verified invitation, session and MFA flows. Phase 5 will define versioned subscribe, message.send, acknowledgement, message.created and notification.created events. Validate Origin, session and channel scope on each action. Persist before acknowledgement and resume over HTTP by cursor. Phase 6 will specify signed raw-body GitHub and Resend callbacks with durable delivery deduplication. These are planned interfaces only.
