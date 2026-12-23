# Transport inventory v1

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

The [Phase 2 inventory](phase-2.md) covers Better Auth and signed Resend callbacks. GitHub callbacks remain future work.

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
