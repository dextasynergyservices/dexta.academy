# Transport inventory v1

## JSON compatibility

The default `application/json` response preserves published v1 object shapes, including nested list items. The Academy web client requests `Accept: application/vnd.dexta.academy.expanded+json, application/json;q=0.9` to receive additional academic, scheduling and review fields. Operations supporting this choice document both response schemas in OpenAPI and send `Vary: Accept`. Both representations use the same authorization and filtering. The request body remains standard JSON.

## P5-E05 notification stream

Connect to `/api/v1/notifications/live` over WSS using the current session and configured web origin. This is a server-only stream. Application frames from the browser close with 1008. Use protocol ping/pong for liveness. An expired or revoked session closes with 4003.

| v1 envelope                              | Consumer behavior                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| `{"v":1,"event":"notification.ready"}`   | Reconcile the count and any open inbox after the handshake or reconnect.       |
| `{"v":1,"event":"notification.created"}` | Reload after committed recipient events. One signal may cover multiple alerts. |
| `{"v":1,"event":"notification.updated"}` | Reconcile read markers and preferences across tabs.                            |

No event carries a message body, grade, person, URL or bearer credential. Signals may repeat or be missed. Use GET `/api/v1/notifications/count` and GET `/api/v1/notifications` for authoritative scope-filtered state. Follow the exclusive before cursor and filter by all or unread. POST `/api/v1/notifications/read` with an id or through the first visible id to mark the snapshot read. POST `/api/v1/notifications/preferences` uses the expected revision. GET `/api/v1/notifications/{id}/destination` rechecks access and returns an allowed page, role and optional room. Treat a scoped 404 as unavailable.

The v1 recipient event key deduplicates the in-app item. The notification row doubles as its dispatch outbox. Critical schedule, deadline and feedback mail uses one stable key per item. Opt-in daily digests use one key per recipient and Africa/Lagos day. A retry keeps the original provider idempotency key and digest count. Email opens the authenticated workspace inbox. No public notification lookup exists.

## P5-E04 discussion and moderation events

The v1 message.send data object optionally includes `file`, a reviewed file UUID selected through GET `/api/v1/channels/{id}/files`. A visible message with an attachment can request POST `/api/v1/messages/{id}/download`. Each request checks current membership, block and content visibility before issuing a short-lived URL. Already issued URLs expire independently. No file bytes or signed URLs travel over the socket.

Server close code 4010 invalidates the current channel after a report, moderation decision or direct block. Discard the transcript and quoted reply, reload authorized rooms and read fresh history before showing content again. A hidden message retains its place in cursor order with `hidden: true` and no usable identity, body, quote or attachment. Channel metadata may contain an author-only moderation notice. A posting restriction takes precedence over the latest report state. Personal unread preferences are independent of posting restrictions.

Lesson and course questions use REST threads and posts. Their room subscription handles access and moderation invalidation. Announcements are read-only shared learning notices. Direct conversations are scoped to an enrollment and assigned mentor. Blocking prevents both participants from reading or sending, and only the blocker can undo the block. Reviewers receive only the scoped report snapshot through the reports endpoint.

The generated REST contract lives in `openapi.json`. The shared package exports `createAcademyClient(origin)` and generated path and operation types. Pass the origin only. Paths include any version prefix. The current probes have no inputs, credentials, resource grants, state transitions or pagination requirements. Do not treat their public scope as a default for future endpoints.

Every response carries a server-generated `X-Request-Id`. Failures use the same value in `requestId`. Consumers localize stable codes and keep internal messages out of the UI. Readiness can return 503 during lifecycle changes. Liveness stays independent. Readiness probes PostgreSQL.

## Non-REST interfaces

The two health reads are public. Interactive documentation at /api/docs and JSON at /api/openapi.json are available only in development on loopback. Production exposes neither. Versioned operations require authenticated scoped access except invitation acceptance, which requires a valid token and challenge.

## Community WebSocket v1

Open `/api/v1/chat` on the API origin using WSS in production. Use the existing browser session cookie. The upgrade requires the exact configured web Origin. Query parameters, a missing session and a mismatched Origin are rejected. This gateway serves one subscribed channel per socket on one API instance. Discover authorized channel IDs through `GET /api/v1/channels`. Pass the track scope as `scope` for version-pinned curriculum channels. Never use a channel ID as proof of membership.

All frames are UTF-8 JSON text. The runtime schemas are `chatRequest` and `chatEvent` in `packages/contracts/src/chat.ts`. Every envelope carries `v` equal to 1, `channelId` and `event`. A synthetic example follows.

```json
{"v":1,"event":"subscribe","channelId":"team:00000000-0000-4000-8000-000000000001"}
{"v":1,"event":"message.send","channelId":"team:00000000-0000-4000-8000-000000000001","data":{"clientMessageId":"00000000-0000-4000-8000-000000000002","body":"Ready for review","reply":null}}
```

| Request      | Response and effects                                                                                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| subscribe    | subscribed returns the latest channel cursor. The previous subscription is replaced.                                                                                                                                    |
| unsubscribe  | unsubscribed clears the subscription.                                                                                                                                                                                   |
| message.send | ack includes the committed message. Other authorized subscribers receive message.created with the same message. Retry the identical payload and clientMessageId after an uncertain result. A changed payload conflicts. |
| Server error | error carries denied, invalid, limited or retry and the clientMessageId when applicable. A failed send has no success acknowledgement.                                                                                  |

Messages contain id, channelId, clientMessageId, author, name, cursor, at, body, reply and quote. Replies reference a message in the same channel. Mentions are plain text. No file bytes, HTML, credentials or global directory. Limits are 2,000 characters, 16 KiB per frame, 30 frames per socket per 10 seconds and 30 new messages per author per minute. Binary and malformed frames close the connection. Code 4003 means access ended. Drop the conversation and in-memory drafts. Code 1013 is retryable with jitter. Heartbeat uses protocol ping/pong only.

After subscribing, read `GET /api/v1/channels/{id}/messages` and merge buffered events by server ID. The latest 40 messages are returned in ascending cursor order. Fetch earlier pages using the oldest cursor and direction before. On reconnect or a sequence gap, request direction after with the last contiguous cursor until more is false. Both boundaries are exclusive. HTTP POST to the same path uses the same payload as data and the same deduplication key. POST to `/api/v1/channels/{id}/read-markers` with cursor and optional muted updates only the caller's marker. Muting suppresses channel badges. Never persist private transcripts in browser storage.

### Phase 5 project decisions and peer observations

All paths below are relative to /api/v1. An assigned mentor can POST submissions/{id}/recommend with revision 0 for a first private recommendation or the observed revision to amend it. Only an assigned Program Lead other than the reviewer can POST submissions/{id}/publish with that exact revision and a reason. GET project-publications/{id} takes the grant scope. Evidence download authorization is checked per submission and file. Publication emits one result notification. Rating levels, scores, feedback and file URLs stay out of the live signal. Stale decisions return a conflict.

Active teammates can POST teams/{id}/observations once per other member during the open window. The assigned mentor can GET the same path and POST teams/{id}/observations/decision once per observation with a reason. Observation text and author identity stay out of team events and notification payloads. The queue omits author identity. Observations do not change grades.

### Draft removal and team assignment

- POST `/api/v1/versions/{id}/discard` and POST `/api/v1/projects/{id}/discard` require the appropriate scoped management grant, draft revision and deletion reason. A successful discard returns the removed ID and records an audit event. A conflicting revision must be reloaded. Published history stays intact through versioning and retirement.
- Team options mark learners unavailable across overlapping releases. Treat `assigned` as an opaque reservation unless it matches the current team. Save rechecks by account under a lock. Refresh options after a conflict. The same learner may participate in successive non-overlapping release windows.
- Community autocomplete uses visible authors in loaded message history. The server remains responsible for resolving recipients and authorizing notifications. HTTPS links open externally without a referrer. No changes to the WebSocket protocol.

### Community mentions

In writable team, cohort and track chats, standalone `@everyone` and `@all` notify the eligible audience at send time, excluding the sender. A full @display name may address a unique eligible participant even before their first message. Suggestions use visible message authors, avoiding a member directory. Direct messages and discussion threads retain individual mention behavior. The existing notification insert applies preferences, mute rules, scope and per-event deduplication. A reply takes precedence for its recipient. Existing WebSocket frames are unchanged.

### Profile views

- GET `/api/v1/me/activity` lists up to three recent team creation, roster change, content publication, project publication or retirement events. Administrators see academy events and assigned leads see their granted scopes. The response contains action codes and UTC times only. Apply the column-specific SELECT grant in `packages/db/runtime-role.sql` for restricted roles.
- GET `/api/v1/enrollments/{id}/project-totals` returns individual project counts for an authorized enrollment on its current curriculum. Reviewed means at least one published recommendation for that assignment. Private submissions, notes and grades are excluded. Existing enrollment payloads remain unchanged.

### Workshops and attendance

GET /api/v1/workshops/{id} takes a cohort-track scope. POST uses the same path. A new session has a client UUID and revision 0. Keep the UUID, original planned day and all targeted tracks fixed on revision. Send a null session with the current revision to cancel. All writes require a reason. A conflict requires reloading the schedule before retry. Times are UTC instants, displayed in Africa/Lagos. The cohort lock serializes concurrent reservations. One active meeting per track and time range is allowed. A confirmed or cancelled slot supersedes its original calendar placeholder on the selected tracks.

The workshop write, audit record and scoped workshop notifications share one transaction. Event keys use v1:workshop:{sessionId}:{revision}. The delivery policy checks active membership. Private evidence and administrative reasons stay out of notifications.

GET /api/v1/attendance/{id} takes a workshop ID and scope query with an optional exclusive after cursor. POST requires both sessionRevision and attendance revision (0 for first record). Pending records a check-in. Present confirms attendance. Excused and proposed do not count. Only assigned leads and administrators can approve an equivalent with evidence. GET /api/v1/attendance/{id}/history uses the learner enrollment ID and omits evidence, reasons and staff identifiers. Cancelled sessions are excluded.

GET /api/v1/workshops/{id}/itinerary requires the active learner's own enrollment ID. It returns session identity, revision, UTC start and end, title, facilitator, location, delivery mode and published agenda. Cancellation removes a session from this feed. The optional calendar download is a private snapshot with a 15-minute display reminder. Download again after rescheduling. Staff agenda suggestions are scoped to the selected track and current curriculum, exclude hidden questions, and supply category counts only. Agenda publication includes only the text that the scheduler chooses to publish.

POST /api/v1/attendance/{id}/follow-up uses a workshop ID, track scope, expected workshop and follow-up revisions, summary, reason and optional practical assignment ID. The roster contains current choices. Assignment targets must be open, published, for the current curriculum and shared by the track. Existing release and submission checks still apply. A summary is shared only with that track and has its own update event. The retrospective field on attendance is visible to that learner and authorized staff. It is omitted from shared summaries, notification payloads and calendar downloads. The evidence field is for staff only.

### Scoped reporting and local interventions

GET /api/v1/staff/totals counts active enrollments and distinct occupied cohort tracks across current grants. GET /api/v1/cohorts/{id}/dashboard requires a matching scope. A name search filters both totals and rows. The exclusive after cursor pages through 20 learners at a time. The denominator for completion is released required lesson instances, and attendance counts confirmed attendance or approved equivalents per learner and non-cancelled workshop that has started. Assessment scores average learner percentages from visible knowledge results. Seven daily counts represent resource confirmations in Africa/Lagos. Refresh processes at most 100 stale summaries per request. Clients should withhold completion percentages when measured differs from active.

POST /api/v1/staff/support evaluates up to 100 local synthetic learners per track. Inactivity, missed required assignments and failed lesson checks are prompts for staff review only. POST /api/v1/staff/support/{id} acknowledges or resolves a case with a plan and reason at the expected revision. POST /api/v1/staff/pauses/{id} uses an enrollment ID and requires management rights. Active pauses suppress interventions. No grade or eligibility changes follow these actions.

GET /api/v1/staff/audit requires an administrator and track scope. The exclusive after cursor returns up to 20 academic events in reverse chronological order. The database view limits reasons to workshop operations, support actions and roster exports. Plans, changes, request bodies and talent records are excluded.

### Academic outcomes and private review in local development

Migration 0033 enables local simulations. The outcomes, assignment metadata, GitHub and scheduler handlers require test or development and a loopback dexta or dexta_test database without URL parameters. Academic subject records must use the synthetic example.invalid domain. Vite development exposes the outcome controls. Do not put real hiring or learner data in these fixtures.

An assigned evaluator submits daily and professionalism levels with a written evidence reference. An assigned lead confirms a different evaluator's review against the current snapshot digest. The transaction records the versioned decision, invalidates an earlier certificate and writes a result notification keyed by v1:graduation:{decision}. A learner can retrieve the published result and current private certificate. POST /api/v1/certificates/{id} accepts an enrollment ID, decision ID, previous certificate reference, reason and action. A replacement requires revocation first. GET requires both the enrollment and active ref. The local PDF is stored in PostgreSQL for simulation. There is no public verification route.

Leads assign an approved packet to a talent reviewer. GET /api/v1/talent-cases returns up to 100 current cases assigned to the current reviewer and authorized talent scopes. A newer academic decision supersedes the old packet. Review confirmation appends a private rubric and rationale. Offer-record cannot send an offer. POST /api/v1/staff/academic-export returns at most 500 synthetic active learners and excludes candidate decisions, reasons and private notes. A larger result requires narrowing the name filter.

### Machine routes

These routes use raw signatures or scoped bearer authentication outside the browser session operations in Swagger. Browser cookies and origins are rejected on GitHub and job calls. No remote schedule or GitHub installation was provisioned.

- POST /api/v1/webhooks/github requires X-GitHub-Delivery (UUID), X-GitHub-Event and X-Hub-Signature-256 over the original body. Only push tips matching a preconfigured assignment, installation ID, repository ID and lower-case owner/name binding are recorded. Duplicate or unrelated deliveries return 204 without new evidence. The manual check in the project review reads observed metadata for the exact submitted SHA. No provider traffic, source checkout or execution occurs. A missing event is not evidence of an invalid submission.
- POST /api/webhooks/resend retains its existing raw Svix signature verification. Signed delivery IDs deduplicate delivered, failed, bounced, suppressed and complaint events. Suppression uses the recipient of the matching local outbox message. Unknown provider IDs do not authorize suppressing other recipients.
- POST /api/v1/internal/jobs/{job} accepts a distinct Authorization Bearer secret per job. Requests with query strings are rejected. The lease is 90 seconds and duplicate claims return claimed=false. Failed or expired runs can be reclaimed. Use CRON_OUTBOX_SECRET for outbox-recovery (15 minutes), CRON_REMINDERS_SECRET for reminders (hourly), CRON_RISK_ROLLUP_SECRET for risk-rollup and CRON_ORPHAN_CLEANUP_SECRET for orphan-cleanup (daily Lagos windows). Recovery wakes notification dispatch and attempts up to ten synthetic outbox rows. Reminders consider at most 25 pending assessments or individual projects due within 24 hours. Support checks process up to five active tracks per run, up to 100 synthetic enrollments each. Cleanup counts up to 20 expired unattached pending objects without deleting anything. Leaderboard repair stays disabled. Jobs never change release visibility.

Support scans prioritize tracks with missing or oldest learner measurements. A scan refreshes unmeasured or stale synthetic enrollments first. A run that finishes after its lease expires returns 503. A failed lease can be retried in the same window. A worker whose lease has been replaced cannot overwrite its successor's result.

For a missing GitHub match, verify the assignment binding and exact submitted commit in the authorized evidence viewer. Check the installation, repository ID and owner/name against the signed delivery. In local testing, replay the matching synthetic push with its original delivery ID. Use the manual metadata check again. A newer branch tip cannot replace submitted evidence. Keep unmatched evidence pending and investigate delivery failures before requesting any live redelivery.

### Chat reactions and personal pins

GET /api/v1/channels/{id}/messages supports literal case-insensitive body search with q, personal filtering with pins=true and the existing before/after cursor. Both filters omit hidden messages. POST /api/v1/channels/{id}/message-actions sets one allowed emoji per writer and message, clears it with null, or sets a private pin with enabled. The response includes the caller's state. Only reaction counts are broadcast after the write and an access check. Replace counts for the matching visible message on receipt. History is authoritative on reload.

```json
{
	"v": 1,
	"event": "reactions.changed",
	"channelId": "team:00000000-0000-4000-8000-000000000001",
	"messageId": "00000000-0000-4000-8000-000000000002",
	"reactions": [{ "emoji": "👍", "count": 2 }]
}
```

### Notification centre

The live notification envelopes remain content-free. On connection or change, refresh GET /api/v1/notifications/count for the overall unread total and role/page badges. GET /api/v1/notifications accepts an optional kind alongside filter, size and before. The opaque group value is for presentation within a page only. Each event retains its own ID and read state. Mark-all uses the newest visible unfiltered cursor to protect newer arrivals.

Resolve GET /api/v1/notifications/{id}/destination on each open. The allowlisted destination can include enrollment, target and record. Use the current session to load the destination. A message filter on channel history or a thread filter on the discussion list retrieves older items without traversing every page. Access changes can make previously visible links unavailable.
