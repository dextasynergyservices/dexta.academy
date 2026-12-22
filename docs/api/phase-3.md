# Programs, cohorts and learning

## Local catalogue and enrollment checks

Apply the Drizzle migrations in order on a local database. Apply packages/db/runtime-role.sql as the owner when using the restricted runtime role. Run the development seed to add the local program and three tracks. The assigned program lead and mentor are synthetic accounts. The seed retains existing passwords and scope IDs. Re-run the seed only in development or an isolated test database.

The owner confirmed that only administrators can create a program and its access scope. Program leads manage assigned programs, tracks and cohorts. Use the Programs workspace to create a fourth track, check duplicate handling, archive it and open its original link. Archived records retain their codes. Track codes are unique within a program. A program archive removes its tracks from new selection without rewriting history.

Create a cohort from an active program and verify Day 30 is 29 calendar days after Day 1 in Africa/Lagos. The wizard proposes four weekly workshops. Changes to scheduled cohorts must keep existing offerings and enough seats for current enrollments. A cohort needs mentors, a workshop plan and published curriculum and policy references for every offering before activation. A cohort transition requires a reason and current revision. Cancellation and archival retain history.

Only scheduled and active offerings accept new enrollments. The cohort row serializes seat reservations. Suspended learners retain their seat. New enrollments, invitation acceptance and grant creation share the reservation check. A transfer closes the prior membership and reserves the new one in one transaction. For active cohorts, preview both pinned curricula and review each completed lesson. Choose an equivalent or leave it unmatched. Confirmation requires the current enrollment revision, both current pins, explicit matches and a reason. The destination receives lesson credit only. The original enrollment keeps its attempts, grades and reflection history. The receiving track must have a seat. Repeat a rejected transfer and verify that the previous grant still works.

Select one scheduled or active offering to export the filtered roster. Only an administrator or assigned lead can export. The audit event records the actor, scope, filter status and count. CSV includes name, verified email, cohort, track and enrollment status. Unverified email cells are blank. Quoting and formula protection apply to all cells. Mentor access depends on matching scope or an active program grant with an offering assignment.

## Curriculum and releases

In the content library, choose a program and track. Create a curriculum and a policy separately. Use only synthetic lessons and the proposed weights in disposable databases until the owner supplies the course catalogue and approved policies. The development seed does not publish teaching material.

Save the ordered curriculum as a draft. Resource entries accept one HTTPS link, text reading or curriculum file ID. Only program authors can initiate curriculum uploads. Files start in the existing quarantine workflow. A different administrator must review the upload. Publication checks the file purpose, program and review state. A learner download requires a fresh check of enrollment, curriculum version, prerequisite and release window. Signed URLs are transient and must stay out of manifests, screenshots and logs.

Publish with a changelog and the draft revision. Concurrent publication of the same revision must succeed once. Check that cloning, publishing and retiring another edition leaves existing pins intact. Preview a migration, review corresponding lessons and confirm with a reason and a fresh idempotency key. Original progress remains on its original version. Approved equivalent completed lessons receive credit. Only matching resources within approved mappings carry confirmation. Check the new release plan before relying on availability.

For each cohort track schedule the pinned lesson, review WAT dates and publish the window. Check the learner calendar before and after opening. Test close, stale revision, individual override, team override and expiry. Team choices come only from current release assignments within the selected scope. Removing an assignment invalidates its grant on subsequent reads. Phase 5 supplies these assignments. No synthetic teams are added by the development seed. Server time governs writes. A visit to a link and confirmation of a required resource are separate events. A practice reflection is required for lesson completion. Required lessons alone count toward learner and mentor totals. The lesson_checks table links an assigned release to a required assessment version and criterion. Each check_progress record identifies one enrollment and a reconciliation state. A missing result blocks completion, and a pass requirement under review appears separately. The assessment module in Phase 4 must write these facts with its own submission, review and correction transactions. No learner mutation can create an assessment result. The mentor roster shows blocker counts without returning reflection text.

## Offline verification

Open a lesson online, reload its link and disconnect the browser. Keep the authorized workspace open. It can reuse in-memory readings scoped by account, grant, enrollment, version and response ETag. Pending changes use IndexedDB. Check the pending indicator and confirm that no completion appears until the server replies. Reconnect and verify one acknowledged mutation. Test stale versions, closed windows, sign-out and a different account. Anonymous offline navigation must remain restricted. A cold offline launch cannot verify a session.

## Verification and recovery

Run `bun run api:generate`, `bun run api:lint`, `bun run locale:check`, `bun run typecheck` and the web production build. Run the isolated integration suite described in phase-2.md and `bun run test:e2e` locally. The catalogue browser test uses synthetic API responses. The integration tests use a restricted runtime role and synthetic session grants for the catalogue assertions.

Preserve snapshots before migrations. Stop membership changes before rolling back application code that does not know about enrollment reservations. Keep the additive tables intact and reconcile grants, enrollments and outstanding invitations before resuming writes. No production changes are authorized by this guide.
