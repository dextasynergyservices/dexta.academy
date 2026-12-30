import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expandedJson } from "@dexta/pkg-contracts";
import * as Sentry from "@sentry/nestjs";
import request from "supertest";
import { vi } from "vitest";
import { WebSocket } from "ws";
import { origin } from "../src/auth.js";
import { createApp } from "../src/bootstrap.js";
import { DatabaseService, hash, token } from "../src/database.js";
import * as features from "../src/local-operations.js";
import * as outcomeModule from "../src/modules/assessments/outcome-evidence.js";
import { FilesService } from "../src/modules/files/files.service.js";
import { R2 } from "../src/modules/files/r2.js";
import { SessionService } from "../src/modules/identity/session.service.js";
import { Turnstile } from "../src/modules/identity/turnstile.js";
import { MailService } from "../src/modules/mail/mail.module.js";
import { Delivery } from "../src/modules/notifications/delivery.js";
import { scheduleEvent } from "../src/modules/notifications/index.js";
import { type EntryTrack, exerciseEntry } from "./entry-journey.js";

vi.mock("@sentry/nestjs", async (importOriginal) => ({
	...(await importOriginal<typeof Sentry>()),
	isInitialized: vi.fn(() => false),
	captureException: vi.fn(() => "synthetic"),
}));

const local = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
const isolated =
	local &&
	local.hostname === "127.0.0.1" &&
	local.pathname === "/dexta_test" &&
	!local.search &&
	process.env.NODE_ENV === "test";
describe.runIf(!!isolated)("Isolated identity workflow", () => {
	// This journey spans catalogue creation through graduation in one database.
	it("checks scoped academic workflows and preserves archived evidence", async () => {
		const app = await createApp();
		await app.listen(0, "127.0.0.1");
		const agent = request.agent(app.getHttpServer());
		const post = (path: string) =>
			agent.post(`/api/v1/${path}`).set("Origin", origin());
		const fixture = "00000000-0000-4000-8000-000000000006";
		const user = "00000000-0000-4000-8000-000000000015";
		const current = vi.spyOn(app.get(SessionService), "current");
		const as = (role: string, scope: string, actor = user) =>
			current.mockResolvedValue({
				id: actor,
				email: "staff@example.invalid",
				staffAuthorized: true,
				grants: [{ scope, role }],
			} as Awaited<ReturnType<SessionService["current"]>>);
		try {
			as("admin", "00000000-0000-4000-8000-000000000005");
			const currentPolicy = (
				await agent.get("/api/v1/business-policies").expect(200)
			).body;
			const policyProposal = {
				...currentPolicy,
				rules: { ...currentPolicy.rules, reminderHours: 23 },
				reason: "Synthetic revision",
			};
			await post("business-policies").send(policyProposal).expect(200);
			await post("business-policies").send(policyProposal).expect(409);
			const programs = {
				code: `P${randomUUID().slice(0, 8).toUpperCase()}`,
				name: "Fixture",
				description: "",
			};
			await post("programs")
				.send({ ...programs, durationDays: 0 })
				.expect(422);
			const createdProgram = (
				await post("programs")
					.send({ ...programs, durationDays: 42 })
					.expect(200)
			).body;
			expect(createdProgram.durationDays).toBe(42);
			const other = createdProgram.id;
			const updatedProgram = await agent
				.patch(`/api/v1/programs/${other}`)
				.set("Origin", origin())
				.send({
					name: "Extended",
					description: "Updated program",
					durationDays: 21,
					revision: 1,
				})
				.expect(200);
			expect(updatedProgram.body.durationDays).toBe(21);
			await post("programs").send(programs).expect(409);
			as("lead", fixture);
			await post("programs").send(programs).expect(403);
			expect(
				(await agent.get("/api/v1/programs").expect(200)).body.canCreate,
			).toBe(false);
			const options = (
				await agent.get(`/api/v1/programs/${fixture}/offerings`).expect(200)
			).body;
			expect(options.tracks.length).toBeGreaterThanOrEqual(3);
			const plan = {
				name: "Synthetic cohort",
				programId: fixture,
				start: "2027-01-28",
				end: "2027-02-26",
				capacity: 20,
				calendar: [{ day: 7, label: "Workshop", workshop: true }],
				offerings: options.tracks.slice(0, 3).map((track: { id: string }) => ({
					trackId: track.id,
					capacity: 10,
					mentors: [options.mentors[0].id],
					curriculumId: null,
					policyId: null,
				})),
			};
			await post("cohorts")
				.send({ ...plan, capacity: 1 })
				.expect(422);
			await post("cohorts")
				.send({ ...plan, programId: other })
				.expect(404);
			const cohort = (await post("cohorts").send(plan).expect(200)).body;
			expect(cohort.blockers).toEqual(["curriculum", "policy"]);
			const action = (name: string, revision: number) =>
				post(`cohorts/${cohort.id}/${name}`).send({
					revision,
					reason: "Verify readiness",
				});
			await action("activate", 1).expect(409);
			await action("schedule", 1).expect(200);
			await action("activate", 2).expect(409);
			as("admin", fixture);
			const noEnrollments = await agent
				.get(`/api/v1/cohorts/${cohort.id}/dashboard`)
				.query({ scope: cohort.offerings[0].scope, q: "" })
				.expect(200);
			expect(noEnrollments.body).toMatchObject({
				active: 0,
				measured: 0,
				held: 0,
				required: 0,
				assessment: null,
				pending: 0,
				items: [],
			});
			const search = {
				size: "10",
				q: "",
				unassigned: false,
				scope: cohort.offerings[0].scope,
			};
			const people = (filters: object) =>
				post("access/people").send({ ...search, ...filters });
			const learnerAccount = "00000000-0000-4000-8000-000000000011";
			expect((await people({ q: "LEARNER@" }).expect(200)).body.rows).toEqual([
				expect.objectContaining({ id: learnerAccount, unassigned: false }),
			]);
			expect(
				(await people({ unassigned: true }).expect(200)).body.rows,
			).not.toContainEqual(expect.objectContaining({ id: learnerAccount }));
			const grants = await agent
				.get("/api/v1/access")
				.query({ kind: "grants", member: learnerAccount })
				.expect(200);
			expect(grants.body.rows.length).toBeGreaterThan(0);
			expect(
				grants.body.rows.every(
					(row: { memberId: string }) => row.memberId === learnerAccount,
				),
			).toBe(true);
			await people({ size: "100" }).expect(422);
			for (const role of ["learner", "mentor", "talent", "evaluator"]) {
				as(role, fixture);
				await people({}).expect(403);
			}
			as("lead", other);
			await people({}).expect(403);
			as("lead", fixture);
			await people({ scope: undefined }).expect(403);
			await people({ unassigned: true }).expect(403);
			expect((await people({ q: "learner@" }).expect(200)).body.rows).toEqual(
				[],
			);
			const reservation = {
				scope: cohort.offerings[0].scope,
				userId: "00000000-0000-4000-8000-000000000011",
				reason: "Synthetic enrollment",
			};
			const claims = await Promise.all([
				post("enrollments").send(reservation),
				post("enrollments").send(reservation),
			]);
			expect(claims.map((r) => r.status).sort()).toEqual([200, 409]);
			expect((await people({ q: "learner@" }).expect(200)).body.rows).toEqual(
				[],
			);
			const enrollment = claims.find((r) => r.status === 200)?.body.id;
			const change = (action: string, revision: number) =>
				agent
					.patch(`/api/v1/enrollments/${enrollment}`)
					.set("Origin", origin())
					.send({ action, revision, reason: "Test roster" });
			await change("suspend", 1).expect(200);
			await change("reinstate", 2).expect(200);
			{
				const endpoint = `workshops/${reservation.scope}`;
				const workshop = {
					id: randomUUID(),
					scopes: [reservation.scope, cohort.offerings[1].scope],
					plannedDay: 7,
					revision: 0,
					reason: "Confirm planned session",
					session: {
						title: "Synthetic lab",
						facilitator: "Demo facilitator",
						remote: false,
						location: "Studio",
						agenda: "Group practice",
						starts: "2027-02-03T09:00:00.000Z",
						ends: "2027-02-03T10:00:00.000Z",
					},
				};
				const raced = await Promise.all([
					post(endpoint).send(workshop),
					post(endpoint).send({
						...workshop,
						id: randomUUID(),
						plannedDay: null,
					}),
				]);
				expect(raced.map((r) => r.status).sort()).toEqual([200, 409]);
				const live = raced.find((r) => r.status === 200)?.body.sessions[0];
				const revision = {
					...workshop,
					id: live.id,
					plannedDay: live.plannedDay,
					revision: 1,
				};
				await post(endpoint).send(workshop).expect(409);
				as("mentor", reservation.scope);
				const read = await agent.get(`/api/v1/${endpoint}`).expect(200);
				expect(read.body.sessions[0]).toMatchObject({
					editable: false,
					scopes: [reservation.scope],
				});
				await post(endpoint).send(revision).expect(403);
				as("mentor", cohort.offerings[2].scope);
				await agent.get(`/api/v1/${endpoint}`).expect(404);
				as("lead", fixture);
				await post(endpoint)
					.send({ ...revision, reason: " " })
					.expect(422);
				await post(endpoint)
					.send({
						...revision,
						session: {
							...workshop.session,
							starts: "2027-02-02T23:30:00.000Z",
						},
					})
					.expect(200);
				await post(endpoint)
					.send({ ...revision, session: null })
					.expect(409);
				const cancelled = await post(endpoint)
					.send({ ...revision, revision: 2, session: null })
					.expect(200);
				expect(cancelled.body.sessions[0].cancelled).toBe(true);
				as("admin", fixture);
				const practice = { ...workshop, id: randomUUID(), plannedDay: null };
				await post(endpoint).send(practice).expect(200);
				await post(endpoint)
					.send({
						...practice,
						revision: 1,
						session: {
							...practice.session,
							starts: "2027-02-03T09:10:00.000Z",
						},
					})
					.expect(200);
				await post(endpoint)
					.send({ ...practice, revision: 2, session: null })
					.expect(200);
			}
			as("mentor", cohort.offerings[1].scope);
			const staff = (await agent.get("/api/v1/staff").expect(200)).body;
			expect(
				staff.workshops.every(
					(w: { cohort: string }) => w.cohort === plan.name,
				),
			).toBe(true);
			as("mentor", randomUUID());
			expect(
				(await agent.get("/api/v1/staff").expect(200)).body.workshops,
			).toEqual([]);
			as("mentor", cohort.offerings[1].scope);
			await agent.get(`/api/v1/enrollments/${enrollment}`).expect(404);
			await agent
				.get(`/api/v1/enrollments/${enrollment}/progress-evidence`)
				.expect(404);
			await agent
				.get(`/api/v1/enrollments/${enrollment}/project-totals`)
				.expect(404);
			as("mentor", reservation.scope);
			await agent.get(`/api/v1/enrollments/${enrollment}`).expect(200);
			await agent
				.get(`/api/v1/enrollments/${enrollment}/progress-evidence`)
				.expect(200, { work: [], sessions: [], support: [] });
			await agent
				.get(`/api/v1/enrollments/${enrollment}/project-totals`)
				.expect(200, { total: 0, reviewed: 0 });
			await change("withdraw", 3).expect(404);
			as("lead", fixture);
			await change("withdraw", 3).expect(200);
			await action("cancel", 2).expect(200);
			await action("schedule", 3).expect(409);
			const attachment = randomUUID();
			const db = app.get(DatabaseService).db.pool;
			await db.query(
				"insert into stored_objects(id,owner_id,scope_id,object_key,mime,bytes,checksum,state,curriculum,reviewed_at) values($1,$2,$3,$4,'application/pdf',100,$5,'ready',false,now())",
				[attachment, user, fixture, `private/${attachment}`, "a".repeat(64)],
			);
			const lesson = {
				id: randomUUID(),
				title: "Synthetic lesson",
				objectives: "Practice",
				instructions: "Read",
				practice: "Try",
				evidence: "Notes",
				discussion: "Questions",
				duration: 20,
				prerequisites: [],
				evaluatorNotes: "Staff only",
				resources: [
					{
						id: randomUUID(),
						title: "Read",
						required: true,
						creator: "Fixture",
						reviewed: "2026-12-21",
						duration: 5,
						section: "",
						url: "https://example.invalid/lesson",
					},
					{
						id: randomUUID(),
						title: "Document",
						required: false,
						creator: "Fixture",
						reviewed: "2026-12-21",
						duration: 5,
						section: "",
						file: attachment,
					},
				],
			};
			const curriculum = {
				kind: "curriculum",
				title: "Fixture curriculum",
				locale: "en",
				competencies: ["Practice"],
				courses: [
					{
						id: randomUUID(),
						title: "Course",
						modules: [{ id: randomUUID(), title: "Module", lessons: [lesson] }],
					},
				],
			};
			const policy = {
				kind: "policy",
				title: "Synthetic policy",
				weights: {
					daily: 15,
					assessments: 10,
					weekly: 25,
					capstone: 30,
					defence: 15,
					professionalism: 5,
				},
				teamPercent: 40,
				pass: 75,
				defenceMinimum: 60,
				minimumCompetency: 3,
				workshops: 3,
			};
			const publish = (id: string) =>
				post(`versions/${id}/publish`).send({
					revision: 1,
					changelog: "Synthetic release",
				});
			await post("business-policies").send(policyProposal).expect(403);
			const gradingLead = "00000000-0000-4000-8000-000000000014";
			const pins = [];
			for (const offer of plan.offerings) {
				as("lead", fixture, gradingLead);
				await post("versions")
					.send({ trackId: offer.trackId, body: policy })
					.expect(403);
				as("admin", fixture);
				const path = `grading-assignments/${offer.trackId}`;
				const rights = (await agent.get(`/api/v1/${path}`).expect(200)).body
					.items[0];
				const assignment = {
					grant: rights.grant,
					reason: "Synthetic grading access",
					enabled: true,
					revision: 0,
				};
				await post(path).send(assignment).expect(200);
				if (!pins.length) {
					await post(path)
						.send({ ...assignment, enabled: false, revision: 1 })
						.expect(200);
					as("lead", fixture, gradingLead);
					await post("versions")
						.send({ trackId: offer.trackId, body: policy })
						.expect(403);
					as("admin", fixture);
					await post(path)
						.send({ ...assignment, revision: 2 })
						.expect(200);
				}
				as("lead", fixture, gradingLead);
				const create = async (body: unknown) =>
					(
						await post("versions")
							.send({ trackId: offer.trackId, body })
							.expect(200)
					).body.id;
				if (!pins.length) {
					const tmp = await create(policy);
					const discard = (revision: number) =>
						post(`versions/${tmp}/discard`).send({
							revision,
							reason: "Unneeded fixture",
						});
					await discard(2).expect(409);
					await discard(1).expect(200);
					await agent.get(`/api/v1/versions/${tmp}`).expect(404);
				}
				const curriculumId = await create(curriculum);
				if (pins.length === 0) {
					await publish(curriculumId).expect(409);
					await db.query(
						"update stored_objects set curriculum=true where id=$1",
						[attachment],
					);
				}
				const attempts = await Promise.all([
					publish(curriculumId),
					publish(curriculumId),
				]);
				expect(attempts.map((r) => r.status).sort()).toEqual([200, 409]);
				const policyId = await create(policy);
				await publish(policyId).expect(200);
				pins.push({ ...offer, curriculumId, policyId });
			}
			const pinned = (
				await post("cohorts")
					.send({ ...plan, offerings: pins })
					.expect(200)
			).body;
			as("lead", fixture);
			await post(`cohorts/${pinned.id}/schedule`)
				.send({ revision: 1, reason: "Fixture schedule" })
				.expect(200);
			await post(`cohorts/${pinned.id}/activate`)
				.send({ revision: 2, reason: "Fixture launch" })
				.expect(200);
			const original = pins[0].curriculumId;
			await post(`versions/${original}/discard`)
				.send({ revision: 1, reason: "Published fixture" })
				.expect(409);
			const clone = (
				await post("versions")
					.send({
						trackId: pins[0].trackId,
						source: original,
						body: { ...curriculum, title: "Synthetic update" },
					})
					.expect(200)
			).body;
			expect((await publish(clone.id).expect(200)).body.revision).toBe(2);
			await post(`versions/${original}/retire`)
				.send({ reason: "Stop new assignments" })
				.expect(200);
			expect(
				(await agent.get(`/api/v1/versions/${original}`).expect(200)).body.body
					.title,
			).toBe(curriculum.title);
			expect(
				(await agent.get(`/api/v1/cohorts/${pinned.id}`).expect(200)).body
					.offerings[0].curriculumId,
			).toBe(original);
			const migration = {
				source: original,
				target: clone.id,
				revision: 3,
				scope: pinned.offerings[0].scope,
			};
			as("admin", fixture);
			await post("migrations/preview").send(migration).expect(403);
			as("lead", fixture);
			const preview = (
				await post("migrations/preview").send(migration).expect(200)
			).body;
			const commit = {
				...migration,
				mapping: [{ from: lesson.id, to: lesson.id }],
				digest: preview.digest,
				idempotencyKey: randomUUID(),
				reason: "Equivalent fixture",
			};
			await post("migrations/commit").send(commit).expect(200);
			await post("migrations/commit").send(commit).expect(200);
			await post("migrations/commit")
				.send({ ...commit, idempotencyKey: randomUUID() })
				.expect(409);
			expect(
				(await agent.get(`/api/v1/cohorts/${pinned.id}`).expect(200)).body
					.offerings[0].curriculumId,
			).toBe(clone.id);
			const scope = pinned.offerings[0].scope;
			const enrollmentId = (
				await post("enrollments")
					.send({ ...reservation, scope })
					.expect(200)
			).body.id;
			const timing = {
				opens: new Date(Date.now() - 60000).toISOString(),
				due: new Date(Date.now() + 600000).toISOString(),
				closes: new Date(Date.now() + 900000).toISOString(),
				attempts: 1,
			};
			const release = {
				scope,
				version: clone.id,
				lesson: lesson.id,
				...timing,
				required: true,
				upcoming: true,
				ai: "guided",
				minutes: null,
				late: "allow",
				visibility: "on-review",
			};
			const activityId = (await post("releases").send(release).expect(200)).body
				.id;
			const learner = () =>
				current.mockResolvedValue({
					id: reservation.userId,
					staffAuthorized: false,
					grants: [{ scope, role: "learner" }],
				} as Awaited<ReturnType<SessionService["current"]>>);
			const path = async () =>
				(await agent.get(`/api/v1/learning/${enrollmentId}`).expect(200)).body;
			{
				// Keep all four past workshops inside the synthetic 30-day window.
				await db.query(
					"update cohorts set start_date=(now() at time zone timezone)::date-28,end_date=(now() at time zone timezone)::date+1 where id=$1",
					[pinned.id],
				);
				const sessionId = randomUUID();
				await db.query(
					"insert into workshops(id,cohort_id,title,starts_at,ends_at,facilitator,location,remote,agenda) values($1,$2,'Demo attendance',now()-interval '1 hour',now(),'Demo mentor','Studio',false,'Practice')",
					[sessionId, pinned.id],
				);
				await db.query(
					"insert into workshop_tracks(workshop_id,scope_id) values($1,$2)",
					[sessionId, scope],
				);
				const endpoint = `attendance/${sessionId}`;
				const item = {
					scope,
					enrollment: enrollmentId,
					revision: 0,
					sessionRevision: 1,
					status: "pending",
					evidence: "",
					reason: "Staff check-in",
				};
				as("mentor", scope);
				await agent.get("/api/v1/mentor/questions").expect(200);
				await agent.get(`/api/v1/${endpoint}?scope=${scope}`).expect(200);
				const check = await post(endpoint).send(item).expect(200);
				expect(check.body.checkedIn).toBeTruthy();
				await post(endpoint).send(item).expect(409);
				await post(endpoint)
					.send({ ...item, status: "excused", revision: 1, reason: "" })
					.expect(422);
				await post(endpoint)
					.send({ ...item, status: "excused", revision: 1 })
					.expect(200);
				const approval = {
					...item,
					revision: 2,
					status: "equivalent",
					evidence: "Private demonstration reference",
					retrospective: "Your personal feedback",
				};
				await post(endpoint).send(approval).expect(403);
				await post(endpoint)
					.send({ ...approval, status: "proposed" })
					.expect(200);
				as("lead", fixture);
				await post(endpoint)
					.send({ ...approval, revision: 3 })
					.expect(403);
				as("admin", fixture);
				await post(endpoint)
					.send({ ...approval, revision: 3 })
					.expect(403);
				as("lead", fixture, "00000000-0000-4000-8000-000000000014");
				await post(endpoint)
					.send({ ...approval, revision: 3 })
					.expect(200);
				const summary = {
					scope,
					summary: "Practice together",
					reason: "Demo recap",
					revision: 0,
					assignment: null,
					sessionRevision: 1,
				};
				await post(`${endpoint}/follow-up`)
					.send({ ...summary, assignment: randomUUID() })
					.expect(422);
				await post(`${endpoint}/follow-up`).send(summary).expect(200);
				await post(`${endpoint}/follow-up`).send(summary).expect(409);
				const evidence = await agent
					.get(`/api/v1/enrollments/${enrollmentId}/progress-evidence`)
					.expect(200);
				expect(evidence.body.sessions).toContainEqual({
					id: sessionId,
					title: expect.any(String),
					starts: expect.any(String),
					status: "equivalent",
					credited: true,
				});
				learner();
				const history = await agent
					.get(`/api/v1/attendance/${enrollmentId}/history`)
					.expect(200);
				expect(history.body[0].status).toBe("equivalent");
				expect(history.body[0].retrospective).toBe(approval.retrospective);
				expect(history.body[0]).toMatchObject({
					credited: true,
					reflection: null,
					canReflect: true,
				});
				const reflectionPath = `attendance/${enrollmentId}/reflection`;
				const note = {
					workshop: sessionId,
					revision: 0,
					body: "I practised navigation.",
				};
				await post(reflectionPath)
					.send({ ...note, status: "present" })
					.expect(422);
				await post(reflectionPath)
					.send({ ...note, workshop: randomUUID() })
					.expect(404);
				await post(reflectionPath).send(note).expect(200);
				await post(reflectionPath).send(note).expect(409);
				const revisedNote = {
					...note,
					body: "I tested the keyboard flow.",
					revision: 1,
				};
				await post(reflectionPath).send(revisedNote).expect(200);
				const privateHistory = `/api/v1/attendance/${enrollmentId}/history`;
				expect(
					(await agent.get(privateHistory).expect(200)).body[0],
				).toMatchObject({
					status: "equivalent",
					retrospective: approval.retrospective,
					reflection: { body: revisedNote.body, revision: 2 },
				});
				as("learner", scope);
				await agent.get(privateHistory).expect(404);
				await post(reflectionPath).send(revisedNote).expect(404);
				for (const role of ["talent", "evaluator"]) {
					as(role, scope);
					await agent.get(`/api/v1/${endpoint}?scope=${scope}`).expect(404);
				}
				for (const [role, grant] of [
					["mentor", scope],
					["lead", fixture],
					["admin", fixture],
				]) {
					as(role, grant);
					const roster = (
						await agent.get(`/api/v1/${endpoint}?scope=${scope}`).expect(200)
					).body;
					expect(roster.items).toContainEqual(
						expect.objectContaining({
							id: enrollmentId,
							revision: 4,
							reflection: { body: revisedNote.body, revision: 2 },
						}),
					);
					await post(reflectionPath).send(revisedNote).expect(404);
				}
				learner();
				const itinerary = `/api/v1/workshops/${enrollmentId}/itinerary`;
				const published = await agent.get(itinerary).expect(200);
				expect(published.body[0].summary).toBe(summary.summary);
				expect(JSON.stringify(published.body)).not.toContain(revisedNote.body);
				expect(JSON.stringify(published.body)).not.toContain(
					approval.retrospective,
				);
				expect(published.body[0]).toMatchObject({
					id: sessionId,
					agenda: "Practice",
				});
				expect(JSON.stringify(published.body)).not.toContain(approval.evidence);
				await agent
					.get(`/api/v1/workshops/${randomUUID()}/itinerary`)
					.expect(404);
				expect(JSON.stringify(history.body)).not.toContain(approval.evidence);
				await post(endpoint)
					.send({ ...approval, revision: 4 })
					.expect(403);
				const gate = async () =>
					(
						await agent
							.get(`/api/v1/learning/${enrollmentId}/academic-profile`)
							.expect(200)
					).body.grade.gates;
				expect(await gate()).toContain("attendance");
				const extra = [randomUUID(), randomUUID(), randomUUID()];
				as("mentor", scope);
				for (const [i, workshopId] of extra.entries()) {
					await db.query(
						"insert into workshops(id,cohort_id,title,starts_at,ends_at,facilitator,location,remote,agenda) values($1,$2,'Practice',now()-($3::int*interval '7 days'),now()-($3::int*interval '7 days')+interval '1 hour','Demo mentor','Studio',false,'Group work')",
						[workshopId, pinned.id, i + 1],
					);
					await db.query(
						"insert into workshop_tracks(workshop_id,scope_id) values($1,$2)",
						[workshopId, scope],
					);
					await post(`attendance/${workshopId}`)
						.send({ ...item, status: i === 2 ? "excused" : "present" })
						.expect(200);
				}
				learner();
				expect(await gate()).not.toContain("attendance");
				{
					const endpoint = `graduation-decisions/${enrollmentId}`;
					const status = async () =>
						(await agent.get(`/api/v1/${endpoint}`).expect(200)).body;
					const cert = `certificates/${enrollmentId}`;
					const reason = "Local evidence test",
						confirm = true;
					expect((await status()).grade).toBeNull();
					await agent.get("/api/v1/talent-cases").expect(403);
					as("mentor", scope);
					await agent.get(`/api/v1/${endpoint}`).expect(403);
					await post(endpoint)
						.send({
							revision: 0,
							review: randomUUID(),
							snapshot: "0".repeat(64),
							reason,
							confirm,
						})
						.expect(403);
					await post("staff/academic-export")
						.send({ scope, q: "" })
						.expect(403);
					as("lead", fixture);
					expect((await status()).grade.gates).toContain("overall");
					await post(endpoint)
						.send({
							revision: 0,
							review: randomUUID(),
							snapshot: "0".repeat(64),
							reason,
							confirm,
						})
						.expect(409);
					await post(cert)
						.send({
							decision: randomUUID(),
							action: "issue",
							previous: null,
							reason,
							confirm,
						})
						.expect(409);
					// Isolate the publication transaction using a synthetic complete evidence packet.
					const reviewer = "00000000-0000-4000-8000-000000000013";
					await db.query(
						"insert into staff_assignments(scope_id,user_id,role) values($1,$2,'evaluator') on conflict do nothing",
						[scope, reviewer],
					);
					const original = outcomeModule.outcomeEvidence;
					const fixtureReview = vi
						.spyOn(outcomeModule, "outcomeEvidence")
						.mockImplementation(async (...args) => {
							const item = await original(...args);
							return {
								...item,
								valid: true,
								snapshot: {
									...item.snapshot,
									daily: [
										{ id: activityId, title: "Synthetic daily activity" },
									],
									submissions: [{ id: activityId, assessment_id: activityId }],
									grade: {
										assessments: 75,
										overall: item.review?.revision === 2 ? 82.8 : 81.55,
										gates: [],
									},
									capstone: {
										id: randomUUID(),
										team: 80,
										individual: 90,
										defence: 70,
									},
								},
							};
						});
					as("evaluator", scope, reviewer);
					const rubricReview = {
						revision: 0,
						marks: {
							daily: [{ activity: activityId, level: 3 }],
							professionalism: 4,
							evidence: "Private assessment note",
						},
					};
					await post(`${endpoint}/reviews`).send(rubricReview).expect(200);
					await post(`${endpoint}/reviews`).send(rubricReview).expect(409);
					const evaluatorStatus = await status();
					expect(evaluatorStatus).toMatchObject({
						lead: false,
						evaluator: true,
						marks: rubricReview.marks,
					});
					const review = evaluatorStatus.review;
					await post(endpoint)
						.send({
							review,
							reason,
							confirm,
							revision: 0,
							snapshot: evaluatorStatus.snapshot,
						})
						.expect(403);
					as("lead", fixture);
					const statusBefore = await status();
					const publication = {
						review,
						reason,
						confirm,
						revision: 0,
						snapshot: statusBefore.snapshot,
					};
					const decision = (await post(endpoint).send(publication).expect(200))
						.body.id;
					await post(endpoint).send(publication).expect(409);
					expect(
						(
							await db.query(
								"select id from notifications where event_key=$1",
								[`v1:graduation:${decision}`],
							)
						).rowCount,
					).toBe(1);
					const issue = {
						decision,
						action: "issue",
						previous: null,
						reason,
						confirm,
					};
					const ref = (await post(cert).send(issue).expect(200)).body.id;
					await post(cert).send(issue).expect(409);
					const download = () => agent.get(`/api/v1/${cert}`).query({ ref });
					learner();
					expect((await status()).marks).toBeNull();
					expect(
						Buffer.from(
							(await download().expect(200)).body.pdf,
							"base64",
						).toString(),
					).toContain("%PDF-1.4");
					as("lead", fixture);
					await post(cert)
						.send({ ...issue, action: "revoke", previous: ref })
						.expect(200);
					await download().expect(404);
					const upload = vi
						.spyOn(app.get(R2), "certificate")
						.mockResolvedValue(undefined);
					const signed = vi
						.spyOn(app.get(R2), "get")
						.mockResolvedValue("https://objects.invalid/private");
					const feature = vi
						.spyOn(features, "hosted")
						.mockImplementation(
							(k) => k === "CERTIFICATES" || k === "GRADUATION",
						);
					try {
						const replacement = (
							await post(cert)
								.send({ ...issue, action: "reissue", previous: ref })
								.expect(200)
						).body.id;
						expect(replacement).not.toBe(ref);
						expect(upload).toHaveBeenCalledWith(
							`certificates/${replacement}.pdf`,
							expect.any(Buffer),
						);
						const path = `/api/v1/${cert}/download`;
						await agent.get(path).query({ ref }).expect(404);
						await agent
							.get(path)
							.query({ ref: replacement })
							.expect(200, { url: "https://objects.invalid/private" });
						expect(signed).toHaveBeenCalledTimes(1);
					} finally {
						feature.mockRestore();
						signed.mockRestore();
						upload.mockRestore();
					}
					await download().expect(404);
					const panel = (
						await agent
							.get(`/api/v1/talent-cases/${enrollmentId}/reviewers`)
							.expect(200)
					).body[0];
					const assignment = await post(`talent-cases/${enrollmentId}/assign`)
						.send({ decision, reviewer: panel.id, confirm })
						.expect(200);
					const timelinePath = `/api/v1/talent-cases/${assignment.body.id}/timeline`;
					as("admin", fixture);
					await agent.get(timelinePath).expect(403);
					await agent.get("/api/v1/talent-cases").expect(403);
					const comparison = "/api/v1/talent-cases/comparison";
					const pair = { left: assignment.body.id, right: fixture };
					await agent.get(comparison).query(pair).expect(403);
					const talentScope = "00000000-0000-4000-8000-000000000004";
					as("talent", talentScope);
					await agent.get(timelinePath).expect(404);
					await agent.get("/api/v1/talent-cases").expect(200, []);
					current.mockResolvedValue({
						id: panel.id,
						staffAuthorized: true,
						grants: [{ scope: talentScope, role: "talent" }],
					} as Awaited<ReturnType<SessionService["current"]>>);
					await agent.get(comparison).query(pair).expect(404);
					await agent
						.get(comparison)
						.query({ ...pair, right: pair.left })
						.expect(404);
					const assignedPage = (
						await agent.get("/api/v1/talent-cases/page").expect(200)
					).body;
					expect(assignedPage.tracks).toContain(assignedPage.items[0].track);
					expect(
						(
							await agent
								.get("/api/v1/talent-cases/page")
								.query({ track: "No assigned track" })
								.expect(200)
						).body.total,
					).toBe(0);
					const frozen = (await agent.get(timelinePath).expect(200)).body;
					expect(frozen).toMatchObject({
						capturedAt: expect.any(String),
						priorRevision: 0,
						entries: expect.any(Array),
					});
					const privateReview = {
						revision: 0,
						confirm,
						review: {
							decision: "hold",
							rationale: "Private panel note",
							discipline: 3,
							thinking: 3,
							learning: 2,
							collaboration: 3,
							initiative: 3,
							professionalism: 3,
						},
					};
					const route = `talent-cases/${assignment.body.id}`;
					await post(route).send(privateReview).expect(200);
					await post(route).send(privateReview).expect(409);
					await agent.get(timelinePath).expect(200, frozen);
					learner();
					expect(JSON.stringify(await status())).not.toContain("Private");
					as("lead", fixture);
					const csv = (
						await post("staff/academic-export")
							.send({ scope, q: "" })
							.expect(200)
					).body.csv;
					expect(csv).toContain("81.55");
					expect(csv).not.toContain("Private");
					const confirmedStatus = await status();
					expect(confirmedStatus.details.canPublish).toBe(false);
					expect(confirmedStatus.details.decisions).toHaveLength(1);
					expect(
						(
							await agent
								.get(`/api/v1/talent-cases/${enrollmentId}/reviewers`)
								.expect(200)
						).body,
					).toContainEqual({ ...panel, assigned: true });
					const activeRef = confirmedStatus.certificate;
					const correction = await db.query(
						`insert into outcome_reviews(enrollment_id,version_id,revision,actor,marks)
						 select enrollment_id,version_id,2,actor,jsonb_set(marks,'{daily,0,level}','4')
						 from outcome_reviews where id=$1 returning id`,
						[review],
					);
					const revised = {
						...publication,
						revision: 1,
						review: correction.rows[0].id,
					};
					await post(endpoint).send(revised).expect(409);
					revised.snapshot = (await status()).snapshot;
					await post(endpoint).send(revised).expect(200);
					fixtureReview.mockRestore();
					const correctedStatus = await status();
					expect(correctedStatus.published).toBe(82.8);
					expect(
						correctedStatus.details.decisions.map(
							(x: { score: number }) => x.score,
						),
					).toEqual([82.8, 81.55]);
					expect(
						(
							await db.query(
								"select snapshot from graduation_decisions where id=$1",
								[decision],
							)
						).rows[0].snapshot.grade.overall,
					).toBe(81.55);
					await agent
						.get(`/api/v1/${cert}`)
						.query({ ref: activeRef })
						.expect(404);
					current.mockResolvedValue({
						id: panel.id,
						staffAuthorized: true,
						grants: [{ scope: talentScope, role: "talent" }],
					} as Awaited<ReturnType<SessionService["current"]>>);
					await agent.get("/api/v1/talent-cases").expect(200, []);
					await agent.get(timelinePath).expect(404);
					await post(route)
						.send({ ...privateReview, revision: 1 })
						.expect(404);
					learner();
				}
				const report = () =>
					agent.get(`/api/v1/cohorts/${pinned.id}/dashboard`).query({ scope });
				await report().expect(403);
				await agent.get("/api/v1/staff/totals").expect(403);
				as("mentor", scope);
				expect(
					(await agent.get("/api/v1/staff/totals").expect(200)).body,
				).toMatchObject({ total: 1, tracks: 1 });
				await agent.get("/api/v1/staff/audit").query({ scope }).expect(403);
				expect(
					(await report().expect(200)).body.items.find(
						(x: { id: string }) => x.id === enrollmentId,
					),
				).toMatchObject({ present: 3, held: 4 });
				expect(
					(await agent.get("/api/v1/staff/totals").expect(200)).body,
				).toMatchObject({ total: 1, measured: 1, tracks: 1 });
				const focus = (enrollment: string) =>
					agent
						.get(`/api/v1/cohorts/${pinned.id}/dashboard`)
						.query({ scope, enrollment });
				expect((await focus(enrollmentId).expect(200)).body).toMatchObject({
					active: 1,
					items: [{ id: enrollmentId, present: 3, held: 4 }],
				});
				expect((await focus(randomUUID()).expect(200)).body).toMatchObject({
					active: 0,
					items: [],
				});
				await post("staff/support").send({ scope }).expect(200);
				await post("staff/support").send({ scope: randomUUID() }).expect(404);
				await db.query(
					"update enrollments set created_at=now()-interval '3 days' where id=$1",
					[enrollmentId],
				);
				await db.query(
					"update learner_metrics set metrics=jsonb_build_object('total',2,'completed',0,'overdue',0) where enrollment_id=$1",
					[enrollmentId],
				);
				const scan = async () =>
					(await post("staff/support").send({ scope }).expect(200)).body;
				expect((await scan()).support).toBe(1);
				const flags = (await scan()).items[0].support;
				const filtered = (support: string) =>
					agent
						.get(`/api/v1/cohorts/${pinned.id}/dashboard`)
						.query({ scope, support });
				expect((await filtered("open").expect(200)).body).toMatchObject({
					active: 1,
					support: 1,
				});
				expect(flags).toHaveLength(1);
				expect(flags[0].kind).toBe("inactive");
				const review = {
					scope,
					state: "acknowledged",
					revision: 1,
					plan: "Arrange coaching",
					reason: "Synthetic support",
				};
				const reviewPath = `staff/support/${flags[0].id}`;
				await post(reviewPath).send(review).expect(200);
				await post(reviewPath).send(review).expect(409);
				await post(reviewPath)
					.send({ ...review, state: "resolved", revision: 2 })
					.expect(200);
				expect((await scan()).support).toBe(0);
				expect((await filtered("open").expect(200)).body).toMatchObject({
					active: 0,
					items: [],
				});
				const pause = {
					scope,
					revision: 0,
					until: new Date(Date.now() + 3600000).toISOString(),
					reason: "Synthetic pause",
				};
				await post(`staff/pauses/${enrollmentId}`).send(pause).expect(403);
				as("lead", fixture);
				await post(`staff/pauses/${enrollmentId}`).send(pause).expect(200);
				expect((await filtered("paused").expect(200)).body).toMatchObject({
					active: 1,
					support: 0,
				});
				as("admin", fixture);
				const auditHistory = (
					await agent.get("/api/v1/staff/audit").query({ scope }).expect(200)
				).body;
				expect(auditHistory.items[0].action).toBe("support.pause");
				expect(JSON.stringify(auditHistory)).not.toContain(review.plan);
				const academy = (await agent.get("/api/v1/staff/totals").expect(200))
					.body;
				expect(academy.academy.learners).toBeGreaterThan(0);
				expect(academy.academy.cohorts).toBeGreaterThan(0);
				expect(academy.measured).toBe(academy.total);
				await agent
					.get("/api/v1/staff/audit")
					.query({ scope, day: "2001-01-01" })
					.expect(200, { items: [], next: null });
				const emptyReport = await agent
					.get(`/api/v1/cohorts/${pinned.id}/dashboard`)
					.query({ scope, q: "Definitely no matching learner 000" })
					.expect(200);
				expect(emptyReport.body).toMatchObject({
					active: 0,
					assessment: null,
					completed: 0,
					required: 0,
					held: 0,
					items: [],
				});
				for (const topic of [
					"attendance",
					"graduation",
					"certificate",
					"export",
					"workshop",
				]) {
					const log = (
						await agent.get("/api/v1/staff/audit").query({ topic }).expect(200)
					).body;
					expect(log.items.length, topic).toBeGreaterThan(0);
					for (const item of log.items) {
						expect(item.action.startsWith(topic)).toBe(true);
						expect(item.scopeName).toBeTruthy();
						expect(item).not.toHaveProperty("changes");
					}
				}
				await db.query(
					"insert into audit_events(actor_id,scope_id,request_id,action,reason,target_id,changes) select actor_id,scope_id,gen_random_uuid(),'support.review','password: omit-me',target_id,'{}' from audit_events where scope_id=$1 limit 1",
					[scope],
				);
				const redacted = await agent
					.get("/api/v1/staff/audit")
					.query({ scope, topic: "support" })
					.expect(200);
				expect(redacted.body.items[0].reason).toBe("[redacted]");
				expect(JSON.stringify(redacted.body)).not.toContain("omit-me");
				as("mentor", scope);
				await db.query(
					"update learner_metrics set stale_after=now() where enrollment_id=$1",
					[enrollmentId],
				);
				expect((await scan()).support).toBe(0);
				const resume = { ...pause, until: null, revision: 1 };
				await post(`staff/pauses/${enrollmentId}`).send(resume).expect(403);
				as("lead", fixture);
				for (const endpoint of [
					"staff/academic-export",
					"enrollments/export",
				]) {
					const csv = (
						await post(endpoint)
							.send({ scope, q: "", support: "paused" })
							.expect(200)
					).body.csv;
					expect(csv.trim().split("\r\n")).toHaveLength(2);
					expect(csv).not.toContain(review.plan);
				}
				await post(`staff/pauses/${enrollmentId}`).send(resume).expect(200);
				await post(`staff/pauses/${enrollmentId}`).send(resume).expect(409);
				expect((await filtered("paused").expect(200)).body.active).toBe(0);
				as("mentor", scope);
				await post(`attendance/${extra[0]}`)
					.send({
						...item,
						status: "absent",
						revision: 1,
						reason: "Fixture correction",
					})
					.expect(200);
				learner();
				expect(await gate()).toContain("attendance");
				await db.query(
					"update workshops set cancelled=true where id=any($1::uuid[])",
					[extra],
				);
				await db.query("update workshops set cancelled=true where id=$1", [
					sessionId,
				]);
				await agent
					.get(`/api/v1/attendance/${enrollmentId}/history`)
					.expect(200, []);
				await agent.get(itinerary).expect(200, []);
				await db.query(
					"update cohorts set start_date=$2,end_date=$3 where id=$1",
					[pinned.id, plan.start, plan.end],
				);
			}
			learner();
			expect(await path()).toMatchObject({
				revision: 2,
				version: clone.id,
				lessons: [],
			});
			const download = () =>
				post(`learning/${enrollmentId}/material`).send({
					version: clone.id,
					resource: lesson.resources[1].id,
				});
			await download().expect(404);
			const discussions = () =>
				agent.get("/api/v1/channels").query({ scope }).expect(200);
			expect((await discussions()).body).toEqual([]);
			await agent.get(`/api/v1/versions/${clone.id}`).expect(403);
			as("lead", fixture);
			await post(`releases/${activityId}/open`)
				.send({ revision: 1, reason: "Publish" })
				.expect(200);
			learner();
			expect(JSON.stringify(await path())).not.toContain("Staff only");
			const notices = async () =>
				(await agent.get("/api/v1/notifications").expect(200)).body;
			const initial = await notices();
			expect(initial.items[0]).toMatchObject({ kind: "release", read: false });
			const alert = initial.items[0].id;
			const link = (id: string) =>
				agent.get(`/api/v1/notifications/${id}/destination`);
			await link(alert).expect(200);
			const pref = { ...initial.preferences, digest: true };
			await post("notifications/preferences").send(pref).expect(200);
			await post("notifications/preferences").send(pref).expect(409);
			for (let i = 0; i < 2; i++)
				await post("notifications/read").send({ through: alert }).expect(200);
			expect((await notices()).unread).toBe(0);
			const alertSocket = new WebSocket(
				(await app.getUrl()).replace("http:", "ws:") +
					"/api/v1/notifications/live",
				{ origin: origin() },
			);
			const signal = async () =>
				JSON.parse(
					String(
						(
							await once(alertSocket, "message", {
								signal: AbortSignal.timeout(5000),
							})
						)[0],
					),
				);
			expect(await signal()).toEqual({ v: 1, event: "notification.ready" });
			const ping = signal();
			await app.get(DatabaseService).db.transaction(async (tx) => {
				for (let i = 0; i < 2; i++)
					await scheduleEvent(tx, "workshop", "demo", scope, enrollmentId);
				await scheduleEvent(tx, "due", "demo", scope, enrollmentId);
			});
			await app.get(Delivery).drain();
			expect(await ping).toEqual({ v: 1, event: "notification.created" });
			alertSocket.close();
			await app.get(Delivery).drain();
			expect((await notices()).unread).toBe(2);
			const filteredInbox = (
				await agent
					.get("/api/v1/notifications")
					.query({ kind: "workshop", filter: "unread" })
					.expect(200)
			).body;
			expect(filteredInbox.items).toHaveLength(1);
			expect(filteredInbox.items[0]).toMatchObject({
				kind: "workshop",
				page: "home",
			});
			expect(filteredInbox.badges).toContainEqual({
				role: "learner",
				page: "home",
				count: 2,
			});
			expect(
				(await link(filteredInbox.items[0].id).expect(200)).body,
			).toMatchObject({ page: "home", enrollment: enrollmentId });
			expect(
				(
					await db.query(
						"select kind from email_outbox where event_key like 'v1:notification:digest:%'",
					)
				).rows,
			).toHaveLength(1);
			const mail = app.get(MailService);
			const sendNotification = vi
				.spyOn(mail, "deliver")
				.mockImplementation(async (_to, _kind, _locale, _url, key) => key);
			sendNotification.mockRejectedValueOnce(new Error("temporary"));
			await mail.drain();
			const retryEmail = (
				await db.query(
					"update email_outbox set next_at=now() where event_key like 'v1:notification:%' and status='pending' and attempts=1 returning id",
				)
			).rows;
			expect(retryEmail).toHaveLength(1);
			await mail.drain();
			expect(
				sendNotification.mock.calls.filter(
					(call) => call[4] === retryEmail[0].id,
				),
			).toHaveLength(2);
			expect(
				sendNotification.mock.calls.some((call) =>
					call[3].endsWith("/app/home#notifications"),
				),
			).toBe(true);
			sendNotification.mockRejectedValueOnce(new Error("temporary"));
			await db.query(
				"update email_outbox set next_at=now() where kind='digest'",
			);
			await mail.drain();
			expect(
				(
					await db.query(
						"select digest_count from email_outbox where kind='digest'",
					)
				).rows[0].digest_count,
			).toBe(2);
			await post("notifications/preferences")
				.send({ ...pref, revision: 1, digest: false })
				.expect(200);
			await db.query(
				"update email_outbox set next_at=now() where kind='digest'",
			);
			await mail.drain();
			expect(
				(await db.query("select status from email_outbox where kind='digest'"))
					.rows[0].status,
			).toBe("suppressed");
			sendNotification.mockRestore();
			const discussionId = `lesson:${scope}:${clone.id}:${lesson.id}`;
			expect((await discussions()).body).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ kind: "course" }),
					expect.objectContaining({ id: discussionId }),
				]),
			);
			await agent.get(`/api/v1/channels/${discussionId}/messages`).expect(200);
			{
				const thread = randomUUID(),
					answer = randomUUID();
				const qa = (room = discussionId, search = "") =>
					agent.get("/api/v1/threads").query({ room, search });
				const patchPost = (
					id: string,
					action: string,
					revision: number,
					body?: string,
				) =>
					agent
						.patch(`/api/v1/posts/${id}`)
						.set("Origin", origin())
						.send({ revision, action, body });
				const mentor = () =>
					current.mockResolvedValue({
						id: options.mentors[0].id,
						staffAuthorized: true,
						grants: [{ scope: fixture, role: "mentor" }],
					} as Awaited<ReturnType<SessionService["current"]>>);
				await post("threads")
					.send({ room: discussionId, id: thread, body: "How do I test?" })
					.expect(200);
				await post(`threads/${thread}/posts`)
					.send({ id: answer, body: "Start small", reply: null })
					.expect(200);
				await patchPost(answer, "verify", 1).expect(403);
				expect(
					(await qa(discussionId, "small").expect(200)).body.items,
				).toHaveLength(1);
				expect(
					(await qa().query({ thread }).expect(200)).body.items,
				).toHaveLength(1);
				expect(
					(await qa().query({ thread: randomUUID() }).expect(200)).body.items,
				).toHaveLength(0);
				await qa(discussionId.replace(scope, randomUUID()), "small").expect(
					404,
				);
				mentor();
				await patchPost(answer, "verify", 1).expect(200);
				learner();
				const replies = () =>
					agent.get(`/api/v1/threads/${thread}/posts`).expect(200);
				expect((await replies()).body.items[0].verified).toBe(true);
				await patchPost(answer, "edit", 1, "Changed").expect(409);
				await patchPost(answer, "edit", 2, "Edited answer").expect(200);
				expect((await replies()).body.items[0].verified).toBe(false);
				await patchPost(thread, "resolve", 1).expect(200);
				await post(`threads/${thread}/posts`)
					.send({ id: randomUUID(), body: "Another", reply: null })
					.expect(409);
				await patchPost(thread, "reopen", 2).expect(200);
				mentor();
				const report = (kind: string, target: string) =>
					post("reports")
						.send({
							kind,
							target,
							reason: "Synthetic review",
							category: "other",
						})
						.expect(200);
				const issue = (await report("post", answer)).body.id;
				expect((await report("post", answer)).body.id).toBe(issue);
				learner();
				expect((await replies()).body.items[0].body).toBeNull();
				expect((await discussions()).body).toContainEqual(
					expect.objectContaining({ id: discussionId, notice: "pending" }),
				);
				expect(
					(await qa(discussionId, "Edited").expect(200)).body.items,
				).toHaveLength(0);
				await agent.get("/api/v1/reports").expect(403);
				const decide = (action: string, revision: number) =>
					post(`reports/${issue}/actions`).send({
						action,
						revision,
						reason: "Reviewed synthetic report",
					});
				await decide("dismiss", 1).expect(403);
				as("lead", fixture);
				const queue = (await agent.get("/api/v1/reports").expect(200)).body;
				expect(queue[0].id).toBe(issue);
				expect(queue[0]).not.toHaveProperty("reporter_id");
				await decide("mute", 1).expect(200);
				learner();
				await post(`threads/${thread}/posts`)
					.send({ id: randomUUID(), body: "Muted", reply: null })
					.expect(403);
				as("lead", fixture);
				await decide("unmute", 2).expect(200);
				await decide("dismiss", 3).expect(200);
				learner();
				expect((await replies()).body.items[0].body).toBe("Edited answer");
				await patchPost(answer, "delete", 3).expect(200);
				expect((await replies()).body.items[0].body).toBeNull();
				expect((await discussions()).body).toContainEqual(
					expect.objectContaining({ id: discussionId, notice: "dismiss" }),
				);
				const dm = `dm:${enrollmentId}:${options.mentors[0].id}`,
					direct = `channels/${dm}`;
				const sendFile = (file: string) =>
					post(`${direct}/messages`).send({
						body: "Reviewed file",
						file,
						clientMessageId: randomUUID(),
						reply: null,
					});
				const file = randomUUID();
				await db.query(
					"insert into stored_objects(id,owner_id,scope_id,object_key,mime,bytes,checksum,state,curriculum) values($1,$2,$3,$4,'application/pdf',100,$5,'quarantine',false)",
					[file, reservation.userId, scope, `private/${file}`, hash(file)],
				);
				await sendFile(file).expect(403);
				await db.query(
					"update stored_objects set state='ready',reviewed_at=now() where id=$1",
					[file],
				);
				const sent = (await sendFile(file).expect(200)).body;
				const downloadFile = () => post(`messages/${sent.id}/download`);
				const signer = vi
					.spyOn(app.get(R2), "get")
					.mockResolvedValue("https://example.invalid/test");
				mentor();
				await downloadFile().expect(200);
				await link(alert).expect(404);
				await post(`${direct}/messages`)
					.send({
						clientMessageId: randomUUID(),
						reply: sent.id,
						body: "Private reply",
					})
					.expect(200);
				learner();
				const replyNotice = (await notices()).items[0];
				expect(replyNotice.kind).toBe("reply");
				expect(JSON.stringify(replyNotice)).not.toContain("Private reply");
				const messageLink = (await link(replyNotice.id).expect(200)).body;
				expect(messageLink).toMatchObject({
					target: "message",
					page: "community",
				});
				const linkedMessages = (
					await agent
						.get(`/api/v1/${direct}/messages`)
						.query({ message: messageLink.record })
						.expect(200)
				).body.items;
				expect(linkedMessages).toEqual([
					expect.objectContaining({ body: "Private reply" }),
				]);
				const mentionName = (
					await db.query('select name from "user" where id=$1', [
						reservation.userId,
					])
				).rows[0].name;
				mentor();
				await post(`${direct}/messages`)
					.send({
						clientMessageId: randomUUID(),
						reply: null,
						body: `@${mentionName} hello`,
					})
					.expect(200);
				learner();
				expect((await notices()).items[0].kind).toBe("mention");
				await post("notifications/preferences")
					.send({ ...pref, revision: 2, mention: false, digest: false })
					.expect(200);
				mentor();
				await post(`${direct}/messages`)
					.send({
						clientMessageId: randomUUID(),
						reply: null,
						body: `@${mentionName} again`,
					})
					.expect(200);
				learner();
				expect(
					(await notices()).items.filter(
						(x: { kind: string }) => x.kind === "mention",
					),
				).toHaveLength(1);
				mentor();
				await post(`${direct}/block`).send({ blocked: true }).expect(200);
				learner();
				await downloadFile().expect(404);
				await sendFile(file).expect(404);
				await link(replyNotice.id).expect(404);
				mentor();
				await post(`${direct}/block`).send({ blocked: false }).expect(200);
				await report("message", sent.id);
				learner();
				const history = (
					await agent.get(`/api/v1/${direct}/messages`).expect(200)
				).body;
				expect(history.items[0]).toMatchObject({ hidden: true, body: "" });
				await downloadFile().expect(404);
				expect(signer).toHaveBeenCalledTimes(1);
				signer.mockRestore();
			}
			await agent
				.get(
					`/api/v1/channels/lesson:${scope}:${randomUUID()}:${lesson.id}/messages`,
				)
				.expect(404);
			const directory = await agent
				.get(`/api/v1/tracks?programId=${fixture}`)
				.expect(403);
			expect(directory.status).toBe(403);
			as("lead", fixture);
			const publishedTrack = (
				await agent.get(`/api/v1/tracks/${options.tracks[0].id}`).expect(200)
			).body;
			expect(publishedTrack).toMatchObject({
				durationDays: 30,
				moduleCount: 1,
				learnerCount: 1,
			});
			learner();
			const testId = randomUUID(),
				itemId = randomUUID();
			const testInput = {
				scope,
				id: testId,
				revision: 0,
				version: clone.id,
				publish: true,
				keys: [{ id: itemId, correct: [1] }],
				body: {
					...timing,
					title: "Synthetic baseline",
					instructions: "No references",
					kind: "entry",
					lesson: null,
					rubric: null,
					randomize: true,
					ai: "independent",
					visibility: "on-review",
					reveal: "never",
					minutes: 5,
					questions: [
						{
							id: itemId,
							type: "single",
							prompt: "Private prompt",
							points: 5,
							skill: "Reasoning",
							choices: ["No", "Yes"],
						},
					],
				},
			};
			await post("assessments").send(testInput).expect(403);
			as("lead", fixture);
			await post("assessments")
				.send({ ...testInput, keys: [] })
				.expect(422);
			await post("assessments").send(testInput).expect(200);
			await post("assessments")
				.send({ ...testInput, revision: 1 })
				.expect(409);
			learner();
			const available = async () =>
				(
					await agent
						.get(`/api/v1/learning/${enrollmentId}/assessments`)
						.expect(200)
				).body;
			expect(JSON.stringify(await available())).not.toContain("Private prompt");
			const start = () =>
				post(`assessments/${testId}/attempts`)
					.send({ enrollment: enrollmentId, request: randomUUID() })
					.expect(200);
			const [one, two] = await Promise.all([start(), start()]);
			expect(one.body.id).toBe(two.body.id);
			expect(JSON.stringify(one.body)).not.toContain("correct");
			const draft = {
				enrollment: enrollmentId,
				revision: 1,
				answers: { [itemId]: "1" },
				disclosure: "No AI",
			};
			const url = `attempts/${one.body.id}`;
			await post(`${url}/answers`).send(draft).expect(200);
			await post(`${url}/answers`).send(draft).expect(409);
			expect((await start()).body.answers).toEqual(draft.answers);
			const send = () =>
				post(`${url}/submit`)
					.send({ ...draft, revision: 2 })
					.expect(200);
			const [a1, a2] = await Promise.all([send(), send()]);
			expect(a1.body.submitted).toBe(a2.body.submitted);
			expect((await available())[0].history[0].score).toBeNull();
			const inspect = () =>
				post(`reviews/${one.body.id}/evidence`).send({ id: scope });
			await inspect().expect(403);
			as("lead", fixture);
			expect((await inspect().expect(200)).body.earned).toBe(5);
			const reviewPath = `reviews/${one.body.id}/evaluate`;
			const review = {
				scope,
				revision: 0,
				action: "publish",
				marks: [],
				feedback: "Good reasoning",
				reason: "",
			};
			learner();
			const graduationNotices = (
				await db.query(
					"select id from notifications where event_key like 'v1:graduation:%' and recipient=$1",
					[reservation.userId],
				)
			).rows.map((row) => row.id);
			expect(graduationNotices).toHaveLength(2);
			expect(
				(await notices()).items
					.filter((x: { kind: string }) => x.kind === "result")
					.map((x: { id: string }) => x.id)
					.sort(),
			).toEqual(graduationNotices.sort());
			as("lead", fixture);
			await post(reviewPath).send(review).expect(403);
			as("lead", fixture, gradingLead);
			const publications = await Promise.all([
				post(reviewPath).send(review),
				post(reviewPath).send({ ...review, feedback: "Concurrent feedback" }),
			]);
			expect(publications.map((response) => response.status).sort()).toEqual([
				200, 409,
			]);
			expect((await inspect().expect(200)).body.history).toHaveLength(1);
			learner();
			const updates = await notices();
			expect(
				updates.items.filter(
					(x: { id: string }) => !graduationNotices.includes(x.id),
				),
			).toContainEqual(expect.objectContaining({ kind: "result" }));
			expect(updates.items).toContainEqual(
				expect.objectContaining({ kind: "feedback" }),
			);
			expect(JSON.stringify(updates)).not.toContain(review.feedback);
			expect(JSON.stringify(updates)).not.toContain("Concurrent feedback");
			as("lead", fixture, gradingLead);
			await post(reviewPath).send(review).expect(409);
			await post(reviewPath)
				.send({ ...review, revision: 1 })
				.expect(422);
			await post(reviewPath)
				.send({ ...review, revision: 1, reason: "Clarified feedback" })
				.expect(200);
			expect((await inspect().expect(200)).body.history).toHaveLength(2);
			const profiles = (
				await agent
					.get(`/api/v1/academic-tracks/${scope}/competencies`)
					.expect(200)
			).body;
			const sourceResult = profiles.find(
				(x: { id: string }) => x.id === enrollmentId,
			).sources[0].id;
			await post(`competencies/${enrollmentId}/verify`)
				.send({
					scope,
					result: sourceResult,
					revision: 0,
					skill: "Reasoning",
					level: 3,
					notes: "Verified",
					next: "Practice",
					reason: "",
				})
				.expect(200);
			const boardId = randomUUID();
			await post("assessments")
				.send({
					...testInput,
					id: boardId,
					body: { ...testInput.body, kind: "knowledge" },
				})
				.expect(200);
			await post("leaderboard/settings")
				.send({
					scope,
					revision: 0,
					enabled: true,
					included: [boardId],
					reason: "Synthetic policy",
				})
				.expect(200);
			const queueInput = { scope, page: 0, filter: "all" };
			const leadQueue = (
				await post("reviews/queue")
					.set("Accept", expandedJson)
					.send(queueInput)
					.expect(200)
			).body;
			expect(leadQueue.total).toBe(1);
			expect(leadQueue).toMatchObject({ assigned: 1, pending: 0 });
			await post("staff/review-oversight").send(queueInput).expect(403);
			as("mentor", scope);
			expect(
				(await agent.get("/api/v1/staff").expect(200)).body.deadlines,
			).toContainEqual(
				expect.objectContaining({
					id: testId,
					title: "Synthetic baseline",
					task: false,
				}),
			);
			as("mentor", randomUUID());
			expect(
				(await agent.get("/api/v1/staff").expect(200)).body.deadlines,
			).toEqual([]);
			await post("staff/review-oversight").send(queueInput).expect(403);
			as("admin", fixture);
			const oversight = (
				await post("staff/review-oversight").send(queueInput).expect(200)
			).body;
			expect(oversight.total).toBe(1);
			const across = (
				await post("staff/review-oversight")
					.send({ page: 0, filter: "all" })
					.expect(200)
			).body;
			expect(across.rows).toContainEqual(oversight.rows[0]);
			for (const filter of ["pending", "reviewed"]) {
				const result = (
					await post("staff/review-oversight")
						.send({ ...queueInput, filter })
						.expect(200)
				).body;
				expect(result.total).toBe(
					oversight.rows[0].reviewed === (filter === "reviewed") ? 1 : 0,
				);
			}
			expect(Object.keys(oversight.rows[0]).sort()).toEqual([
				"enrollment",
				"id",
				"name",
				"reviewed",
				"submitted",
				"title",
			]);
			await inspect().expect(403);
			current.mockResolvedValue({
				id: options.mentors[0].id,
				staffAuthorized: true,
				grants: [{ scope: fixture, role: "mentor" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			expect(
				(
					await post("reviews/queue")
						.set("Accept", expandedJson)
						.send(queueInput)
						.expect(200)
				).body,
			).toMatchObject({ total: 0, assigned: 0, pending: 0 });
			await inspect().expect(404);
			learner();
			expect(
				(await available()).find((x: { id: string }) => x.id === testId)
					.history[0].score,
			).toBe(100);
			const profile = (
				await agent
					.get(`/api/v1/learning/${enrollmentId}/academic-profile`)
					.expect(200)
			).body;
			expect(profile.history[0].level).toBe(3);
			expect(profile.grade.overall).toBeNull();
			const leaderboard = () =>
				post("leaderboard")
					.send({ id: enrollmentId, window: "all", page: 0 })
					.expect(200);
			expect((await leaderboard()).body.rows).toEqual([]);
			await post("leaderboard/privacy")
				.send({ id: enrollmentId, hidden: true })
				.expect(200);
			expect((await leaderboard()).body.hidden).toBe(true);
			expect(profile.snapshots).toHaveLength(2);
			const takeQuiz = () =>
				post(`assessments/${boardId}/attempts`).send({
					enrollment: enrollmentId,
					request: randomUUID(),
				});
			const quiz = (await takeQuiz().expect(200)).body;
			const submitQuiz = () => post(`attempts/${quiz.id}/submit`).send(draft);
			as("lead", fixture);
			await post(`releases/${boardId}/close`)
				.send({ reason: "Verify close boundary", revision: 1 })
				.expect(200);
			learner();
			await submitQuiz().expect(409);
			as("lead", fixture);
			await post(`releases/${boardId}/overrides`)
				.send({
					...timing,
					enrollment: enrollmentId,
					reason: "Approved retry",
					revision: 2,
					attempts: 2,
				})
				.expect(200);
			learner();
			await submitQuiz().expect(200);
			expect((await leaderboard()).body.own).toBeNull();
			as("lead", fixture, gradingLead);
			await post(`reviews/${quiz.id}/evaluate`).send(review).expect(200);
			learner();
			expect((await leaderboard()).body.own).toMatchObject({
				rank: 1,
				score: 100,
			});
			const retest = (await takeQuiz().expect(200)).body;
			expect(retest.id).not.toBe(quiz.id);
			await post(`attempts/${retest.id}/submit`)
				.send({ ...draft, answers: { [itemId]: "0" } })
				.expect(200);
			await takeQuiz().expect(409);
			expect((await leaderboard()).body.own.score).toBe(100);
			as("lead", fixture);
			const evaluatorId = options.mentors[0].id;
			await db.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'evaluator',$2)",
				[evaluatorId, scope],
			);
			await post(`reviews/${retest.id}/assign`)
				.send({ scope, revision: 0, assignee: evaluatorId })
				.expect(200);
			current.mockResolvedValue({
				id: evaluatorId,
				staffAuthorized: true,
				grants: [{ scope, role: "evaluator" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			await agent
				.get(`/api/v1/academic-tracks/${scope}/assessments`)
				.expect(403);
			await inspect().expect(404);
			await post(`reviews/${retest.id}/evaluate`)
				.send({ ...review, revision: 1 })
				.expect(200);
			learner();
			expect((await leaderboard()).body.own.score).toBe(0);
			const report = () =>
				post("leaderboard/report").send({ id: scope, window: "all", page: 0 });
			await report().expect(403);
			as("lead", fixture);
			expect((await report().expect(200)).body).toMatchObject({
				own: null,
				rows: [],
			});
			learner();
			expect((await leaderboard()).body.rows).toEqual([]);
			as("lead", fixture);
			const rubricId = randomUUID(),
				written = randomUUID(),
				mixedId = randomUUID();
			const rubricInput = {
				scope,
				version: clone.id,
				id: rubricId,
				revision: 0,
				publish: true,
				body: {
					title: "Synthetic rubric",
					criteria: [
						{
							id: randomUUID(),
							title: "Clarity",
							weight: 100,
							anchors: ["None", "Initial", "Partial", "Clear", "Complete"],
						},
					],
				},
			};
			await post("rubrics").send(rubricInput).expect(200);
			const project = {
				id: randomUUID(),
				program: fixture,
				revision: 0,
				body: {
					title: "Synthetic community events",
					scenario: "Help neighbours discover events",
					objectives: "Plan and launch an event page",
					criteria: "Complete the registration flow",
					ai: "guided",
					rubric: rubricId,
					milestones: ["Review prototype"],
					tracks: plan.offerings.map(
						(item: { trackId: string }) => item.trackId,
					),
					deliverables: ["repository", "design", "image"].map((type, i) => ({
						type,
						owner: "individual",
						required: true,
						dueRule: "By the assignment deadline",
						track: plan.offerings[i].trackId,
						instructions: [
							"Build app",
							"Design user flow",
							"Produce campaign artwork",
						][i],
					})),
				},
			};
			project.body.deliverables.push({
				...project.body.deliverables[0],
				type: "pdf",
				required: false,
				instructions: "Optional QA log",
			});
			as("lead", other);
			await post("projects").send(project).expect(403);
			as("lead", fixture);
			await post("projects")
				.send({ ...project, body: { ...project.body, rubric: randomUUID() } })
				.expect(422);
			await post("projects")
				.send({
					...project,
					body: {
						...project.body,
						tracks: [...project.body.tracks, randomUUID()],
					},
				})
				.expect(422);
			await post("projects").send(project).expect(200);
			const transition = { program: fixture, action: "publish", revision: 1 };
			const publishBrief = () =>
				post(`projects/${project.id}/state`).send(transition);
			expect(
				(await Promise.all([publishBrief(), publishBrief()]))
					.map((r) => r.status)
					.sort(),
			).toEqual([200, 409]);
			await post("projects")
				.send({ ...project, revision: 2 })
				.expect(409);
			const newBrief = await post("projects")
				.send({
					...project,
					id: randomUUID(),
					source: project.id,
					body: { ...project.body, title: "Updated events" },
				})
				.expect(200);
			expect(newBrief.body.version).toBe(2);
			const discardBrief = (id: string, revision: number) =>
				post(`projects/${id}/discard`).send({
					program: fixture,
					revision,
					reason: "Discard fixture",
				});
			await discardBrief(project.id, 2).expect(409);
			await discardBrief(newBrief.body.id, 2).expect(409);
			await discardBrief(newBrief.body.id, 1).expect(200);
			const otherRelease = randomUUID();
			await post("projects")
				.send({ ...project, id: otherRelease })
				.expect(200);
			await post(`projects/${otherRelease}/state`).send(transition).expect(200);
			const testDay = (offset: number) =>
				new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
			as("lead", fixture, gradingLead);
			const capstone = (
				await post("cohorts")
					.send({
						...plan,
						name: "Synthetic teamwork",
						start: testDay(-16),
						end: testDay(13),
						offerings: pins.map((p, i) =>
							i === 0 ? { ...p, curriculumId: clone.id } : p,
						),
					})
					.expect(200)
			).body;
			as("lead", fixture);
			await post(`cohorts/${capstone.id}/schedule`)
				.send({ revision: 1, reason: "Team fixture" })
				.expect(200);
			await post(`cohorts/${capstone.id}/activate`)
				.send({ revision: 2, reason: "Team fixture" })
				.expect(200);
			const teamUsers = [11, 13, 16].map(
				(n) => `00000000-0000-4000-8000-0000000000${n}`,
			);
			const members: import("@dexta/pkg-contracts").TeamRoster["members"] = [];
			for (const [i, userId] of teamUsers.entries()) {
				const claim = await post("enrollments")
					.send({
						scope: capstone.offerings[i].scope,
						userId,
						reason: "Team fixture",
					})
					.expect(200);
				members.push({
					enrollment: claim.body.id,
					role: "Contributor",
					responsibility: "Deliver assigned work",
				});
			}
			const teamMember = (idx: number) =>
				current.mockResolvedValue({
					id: teamUsers[idx],
					staffAuthorized: false,
					grants: [{ scope: capstone.offerings[idx].scope, role: "learner" }],
				} as Awaited<ReturnType<SessionService["current"]>>);
			const pairing = {
				id: randomUUID(),
				name: "Team 04",
				mentor: options.mentors[0].id,
				cohort: capstone.id,
				version: project.id,
				members,
				reason: "Kickoff",
			};
			as("lead", other);
			await post("teams").send(pairing).expect(404);
			as("lead", fixture);
			await agent.get("/api/v1/teams/plan").expect(200);
			const eligible = await agent
				.get("/api/v1/teams/options")
				.query({ cohort: capstone.id, version: project.id })
				.expect(200);
			expect(eligible.body.learners).toHaveLength(3);
			expect(eligible.body).not.toHaveProperty("limits");
			as("admin", fixture);
			await post("business-policies")
				.send({
					...policyProposal,
					revision: 1,
					rules: {
						...policyProposal.rules,
						teamMin: 4,
						allowExceptions: false,
					},
				})
				.expect(200);
			as("lead", fixture);
			const pinnedOptions = await agent
				.get("/api/v1/teams/options")
				.set("Accept", expandedJson)
				.query({ cohort: capstone.id, version: project.id })
				.expect(200);
			expect(pinnedOptions.body.limits).toEqual({
				min: 3,
				max: 5,
				exceptions: true,
			});
			const competing = await Promise.all([
				post("teams").send(pairing),
				post("teams").send({ ...pairing, id: randomUUID(), name: "Team 05" }),
			]);
			expect(competing.map((r) => r.status).sort()).toEqual([200, 409]);
			const teamKey = competing.find((r) => r.status === 200)?.body.id;
			const teamPath = `/api/v1/teams/${teamKey}`;
			const operations = await agent.get("/api/v1/me/activity").expect(200);
			expect(operations.body[0]).toEqual({
				action: "team.created",
				at: expect.any(String),
			});
			as("lead", other);
			expect(
				(await agent.get("/api/v1/me/activity").expect(200)).body,
			).not.toContainEqual(operations.body[0]);
			teamMember(0);
			await agent.get("/api/v1/me/activity").expect(403);
			as("lead", fixture);
			const appointment = {
				revision: 0,
				starts: new Date(Date.now() + 86400000).toISOString(),
				reason: "Demo final presentation",
			};
			const schedule = (entry: {
				revision: number;
				starts: string | null;
				reason: string;
			}) =>
				agent.patch(`${teamPath}/defence`).set("Origin", origin()).send(entry);
			as("lead", other);
			await schedule(appointment).expect(404);
			as("evaluator", capstone.offerings[0].scope);
			await schedule(appointment).expect(403);
			as("lead", fixture);
			await schedule({
				...appointment,
				starts: "2000-01-01T00:00:00.000Z",
			}).expect(422);
			const slots = await Promise.all([
				schedule(appointment),
				schedule(appointment),
			]);
			expect(slots.map((r) => r.status).sort()).toEqual([200, 409]);
			as("admin", fixture);
			await schedule({
				...appointment,
				revision: 1,
				starts: new Date(Date.now() + 90000000).toISOString(),
			}).expect(200);
			await schedule({ ...appointment, revision: 2, starts: null }).expect(200);
			as("lead", fixture);
			await schedule({ ...appointment, revision: 3 }).expect(200);
			const alternate = await agent
				.get("/api/v1/teams/options")
				.query({ cohort: capstone.id, version: otherRelease })
				.expect(200);
			expect(
				alternate.body.learners.filter(
					(x: { assigned: string | null }) => x.assigned,
				),
			).toHaveLength(3);
			await post("teams")
				.send({
					...pairing,
					id: randomUUID(),
					version: otherRelease,
					name: "Overlapping",
				})
				.expect(409);
			teamMember(0);
			const originalSpace = (await agent.get(teamPath).expect(200)).body;
			expect(originalSpace).not.toHaveProperty("defenceAt");
			expect(originalSpace).not.toHaveProperty("defenceRevision");
			const space = (
				await agent.get(teamPath).set("Accept", expandedJson).expect(200)
			).body;
			expect(space).toMatchObject({
				defenceAt: appointment.starts,
				defenceRevision: 4,
				revision: 1,
			});
			expect(space.members).toHaveLength(3);
			expect(space.status).toBe("open");
			expect(space).not.toHaveProperty("submissions");
			const channelId = `team:${teamKey}`;
			const room = `channels/${channelId}`;
			const chatHistory = `/api/v1/${room}/messages`;
			const socketUrl = `${(await app.getUrl()).replace("http:", "ws:")}/api/v1/chat`;
			const forged = new WebSocket(socketUrl, {
				origin: "https://example.invalid",
			});
			await expect(once(forged, "open")).rejects.toThrow("403");
			const socket = new WebSocket(socketUrl, { origin: origin() });
			await once(socket, "open");
			const event = async (event: string, data?: object) => {
				const result = once(socket, "message", {
					signal: AbortSignal.timeout(5000),
				});
				socket.send(JSON.stringify({ v: 1, event, channelId, data }));
				return JSON.parse(String((await result)[0]));
			};
			expect(await event("subscribe")).toMatchObject({
				event: "subscribed",
				cursor: 0,
			});
			const payload = {
				clientMessageId: randomUUID(),
				body: "@everyone Synthetic chat",
				reply: null,
			};
			const ack = await event("message.send", payload);
			expect(ack).toMatchObject({ event: "ack", message: { cursor: 1 } });
			expect(await event("message.send", payload)).toEqual(ack);
			const audienceRows = await db.query(
				"select recipient from notifications where source=$1 and kind='mention'",
				[ack.message.id],
			);
			expect(audienceRows.rows.length).toBeGreaterThanOrEqual(2);
			expect(
				audienceRows.rows.some((x) => x.recipient === ack.message.author),
			).toBe(false);
			expect(new Set(audienceRows.rows.map((x) => x.recipient)).size).toBe(
				audienceRows.rows.length,
			);
			expect(
				await event("message.send", { ...payload, body: "Changed" }),
			).toMatchObject({ event: "error", code: "invalid" });
			current.mockRejectedValueOnce(new Error("Simulated persistence outage"));
			expect(
				await event("message.send", {
					...payload,
					clientMessageId: randomUUID(),
				}),
			).toMatchObject({ event: "error", code: "retry" });
			const broadcast = once(socket, "message", {
				signal: AbortSignal.timeout(5000),
			});
			await post(`${room}/messages`)
				.send({
					...payload,
					clientMessageId: randomUUID(),
					reply: ack.message.id,
				})
				.expect(200);
			expect(JSON.parse(String((await broadcast)[0]))).toMatchObject({
				event: "message.created",
				message: { cursor: 2, quote: "@everyone Synthetic chat" },
			});
			socket.close();
			await once(socket, "close");
			expect(
				(await agent.get(`${chatHistory}?direction=after&cursor=1`).expect(200))
					.body.items,
			).toHaveLength(1);
			expect(
				(await agent.get(`${chatHistory}?cursor=2`).expect(200)).body.items,
			).toHaveLength(1);
			await agent
				.get(`/api/v1/channels/track:${capstone.offerings[1].scope}/messages`)
				.expect(404);
			const react = { message: ack.message.id, kind: "reaction", emoji: "👍" };
			const actions = `${room}/message-actions`;
			for (let i = 0; i < 2; i++) {
				expect(
					(await post(actions).send(react).expect(200)).body,
				).toMatchObject({ mine: "👍", reactions: [{ emoji: "👍", count: 1 }] });
			}
			await post(actions)
				.send({ ...react, emoji: "invalid" })
				.expect(422);
			await post(actions)
				.send({ ...react, emoji: null })
				.expect(200);
			await post(actions)
				.send({ message: react.message, kind: "pin", enabled: true })
				.expect(200);
			const pinnedMessages = await agent
				.get(chatHistory)
				.query({ pins: "true", q: "sYnThEtIc" })
				.expect(200);
			expect(pinnedMessages.body.items).toMatchObject([
				{ id: react.message, pinned: true, reactions: [] },
			]);
			expect(
				(await agent.get(chatHistory).query({ q: "%" }).expect(200)).body.items,
			).toEqual([]);
			await post(
				`channels/track:${capstone.offerings[0].scope}/message-actions`,
			)
				.send(react)
				.expect(422);
			await post(`channels/track:${capstone.offerings[0].scope}/messages`)
				.send({ ...payload, reply: ack.message.id })
				.expect(422);
			await post(`${room}/read-markers`)
				.send({ cursor: 2, muted: true })
				.expect(200);
			expect(
				(await post(`${room}/read-markers`).send({ cursor: 1 }).expect(200))
					.body,
			).toMatchObject({ cursor: 2, muted: true });
			teamMember(1);
			expect(
				(await agent.get("/api/v1/channels").expect(200)).body,
			).toContainEqual(expect.objectContaining({ id: channelId, unread: 2 }));
			teamMember(0);
			const submit = (payload: object) =>
				post(`teams/${teamKey}/submission`).send(payload);
			const receipt = () => agent.get(`${teamPath}/submission`);
			const proposal = randomUUID();
			const shared = {
				work: "Community registration",
				link: "https://example.invalid/events",
				disclosure: "No assistance",
			};
			const contribute = randomUUID();
			await submit({
				action: "propose",
				revision: 1,
				id: proposal,
				evidence: shared,
			}).expect(200);
			await submit({ action: "deliver", proposal }).expect(409);
			teamMember(1);
			await submit({ action: "confirm", proposal }).expect(200);
			await submit({ action: "confirm", proposal }).expect(409);
			await submit({ action: "deliver", proposal }).expect(403);
			teamMember(2);
			const exception = {
				action: "except",
				proposal,
				member: members[2].enrollment,
				reason: "Authorized absence",
			};
			await submit(exception).expect(403);
			current.mockResolvedValue({
				id: pairing.mentor,
				staffAuthorized: true,
				grants: [{ scope: fixture, role: "mentor" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			await submit({ ...exception, reason: "" }).expect(422);
			await submit(exception).expect(200);
			expect(
				(await receipt().expect(200)).body.proposals[0].exceptions,
			).toEqual([members[2].enrollment]);
			teamMember(0);
			await submit({ action: "deliver", proposal }).expect(200);
			await submit({ action: "deliver", proposal }).expect(409);
			await submit({
				action: "contribute",
				proposal,
				id: contribute,
				evidence: { ...shared, defence: "Private explanation" },
			}).expect(200);
			expect((await receipt().expect(200)).body.private.defence).toBe(
				"Private explanation",
			);
			teamMember(1);
			expect((await receipt().expect(200)).body.private).toBeNull();
			const second = randomUUID();
			await submit({
				action: "contribute",
				proposal,
				id: second,
				evidence: shared,
			}).expect(422);
			await submit({
				action: "contribute",
				proposal,
				id: second,
				evidence: { ...shared, defence: "Second learner" },
			}).expect(200);
			await agent.get("/api/v1/defences").expect(403);
			teamMember(0);
			const taskId = randomUUID();
			await post(`teams/${teamKey}/tasks`)
				.send({
					id: taskId,
					title: "Review flow",
					milestone: space.milestones[0].id,
					owner: members[0].enrollment,
					due: timing.due,
					resource: "",
				})
				.expect(200);
			const move = (revision: number, status: string, reason = "") =>
				agent
					.patch(`/api/v1/tasks/${taskId}`)
					.set("Origin", origin())
					.send({ status, reason, revision });
			expect(
				(await Promise.all([move(1, "doing"), move(1, "doing")]))
					.map((r) => r.status)
					.sort(),
			).toEqual([200, 409]);
			await move(2, "blocked").expect(422);
			await move(2, "blocked", "Waiting on copy").expect(200);
			await move(3, "done").expect(200);
			await move(4, "doing", "Try again").expect(422);
			const peerPath = `teams/${teamKey}/observations`;
			const observation = {
				subject: members[1].enrollment,
				body: "Synthetic confidential observation",
			};
			const observed = (await post(peerPath).send(observation).expect(200)).body
				.id;
			await post(peerPath).send(observation).expect(409);
			await post(peerPath)
				.send({ ...observation, subject: members[0].enrollment })
				.expect(409);
			teamMember(1);
			await agent.get(`/api/v1/${peerPath}`).expect(403);
			expect(
				JSON.stringify((await agent.get(teamPath).expect(200)).body),
			).not.toContain(observation.body);
			current.mockResolvedValue({
				id: pairing.mentor,
				staffAuthorized: true,
				grants: [{ scope: fixture, role: "mentor" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			await move(4, "doing", "Review requested").expect(200);
			const privateQueue = await agent.get(`/api/v1/${peerPath}`).expect(200);
			expect(privateQueue.body[0]).toEqual({
				...observation,
				id: observed,
				decision: null,
			});
			const verifyObservation = () =>
				post(`${peerPath}/decision`).send({
					id: observed,
					decision: "verified",
					reason: "Checked with evidence",
				});
			await verifyObservation().expect(200);
			await verifyObservation().expect(409);
			as("lead", fixture);
			const changeTeam = (
				handoff = members[2].enrollment,
				reason = "Change team assignment",
			) =>
				agent
					.patch(`${teamPath}/members`)
					.set("Origin", origin())
					.send({
						revision: 1,
						members: members.slice(1),
						mentor: pairing.mentor,
						reason,
						handoff,
					});
			await changeTeam(members[0].enrollment).expect(422);
			await changeTeam(members[2].enrollment, "").expect(422);
			current.mockImplementation(async (req) =>
				req.url === "/api/v1/chat"
					? ({
							id: teamUsers[0],
							staffAuthorized: false,
							grants: [{ scope: capstone.offerings[0].scope, role: "learner" }],
						} as Awaited<ReturnType<SessionService["current"]>>)
					: ({
							id: user,
							staffAuthorized: true,
							grants: [{ scope: fixture, role: "lead" }],
						} as Awaited<ReturnType<SessionService["current"]>>),
			);
			const live = new WebSocket(socketUrl, { origin: origin() });
			await once(live, "open");
			const subscribed = once(live, "message", {
				signal: AbortSignal.timeout(5000),
			});
			live.send(JSON.stringify({ v: 1, event: "subscribe", channelId }));
			expect(JSON.parse(String((await subscribed)[0])).event).toBe(
				"subscribed",
			);
			const kicked = once(live, "close", { signal: AbortSignal.timeout(5000) });
			await changeTeam().expect(200);
			expect((await kicked)[0]).toBe(4003);
			await changeTeam().expect(409);
			teamMember(0);
			await agent.get(teamPath).expect(404);
			await move(5, "done").expect(404);
			await receipt().expect(404);
			await agent.get(chatHistory).expect(404);
			await post(`${room}/messages`).send(payload).expect(404);
			teamMember(1);
			expect((await receipt().expect(200)).body.members).toHaveLength(3);
			const reviewerScope = capstone.offerings[0].scope;
			as("evaluator", reviewerScope);
			expect(
				(await agent.get("/api/v1/defence-sessions").expect(200)).body,
			).toEqual([]);
			expect(
				(await agent.get("/api/v1/defences").expect(200)).body,
			).toHaveLength(0);
			await db.query(
				"insert into staff_assignments(scope_id,user_id,role) values($1,$2,'evaluator')",
				[reviewerScope, user],
			);
			expect(
				(
					await post("reviews/queue")
						.set("Accept", expandedJson)
						.send({ scope: reviewerScope, filter: "pending", page: 0 })
						.expect(200)
				).body.unverified,
			).toEqual(expect.any(Number));
			expect(
				(await agent.get("/api/v1/defence-sessions").expect(200)).body,
			).toMatchObject([
				{ team: teamKey, scopes: [reviewerScope], starts: appointment.starts },
			]);
			const evaluate = () =>
				post(`defences/${contribute}`).send({
					team: [3],
					individual: [4],
					defence: [2],
					rationale: "Supported by the walkthrough",
				});
			await evaluate().expect(200);
			await evaluate().expect(409);
			expect(
				(
					await agent
						.get("/api/v1/defences")
						.set("Accept", expandedJson)
						.expect(200)
				).body[0],
			).toMatchObject({
				teamScore: 75,
				scope: reviewerScope,
				submitted: expect.any(String),
				teamWeight: 40,
				individualScore: 100,
				defenceScore: 50,
				capstone: 90,
			});
			const secondScope = capstone.offerings[1].scope;
			await db.query(
				"insert into staff_assignments(scope_id,user_id,role) values($1,$2,'evaluator')",
				[secondScope, user],
			);
			as("evaluator", secondScope);
			const secondMarks = {
				individual: [2],
				defence: [4],
				rationale: "Second walkthrough",
			};
			await post(`defences/${second}`)
				.send({ ...secondMarks, team: [1] })
				.expect(409);
			await post(`defences/${second}`).send(secondMarks).expect(200);
			expect(
				(await agent.get("/api/v1/defences").expect(200)).body,
			).toMatchObject([
				{ teamScore: 75, individualScore: 50, capstone: 60, defenceScore: 100 },
			]);
			teamMember(1);
			expect((await agent.get(teamPath).expect(200)).body.members).toHaveLength(
				2,
			);
			expect((await agent.get(teamPath).expect(200)).body.tasks[0].owner).toBe(
				members[2].enrollment,
			);
			as("lead", fixture);
			const recipients = await agent
				.get(`/api/v1/projects/${project.id}/targets?program=${fixture}`)
				.expect(200);
			const recipient = recipients.body.find(
				(x: { id: string }) => x.id === enrollmentId,
			);
			const assignment = {
				...timing,
				late: "allow",
				attempts: 2,
				id: randomUUID(),
				program: fixture,
				version: project.id,
				enrollment: enrollmentId,
				mentor: recipient.mentors[0].id,
			};
			await post("assignments").send(assignment).expect(200);
			as("lead", fixture, gradingLead);
			const repeatCohort = (
				await post("cohorts")
					.send({
						...plan,
						name: "Synthetic repeat",
						offerings: pins.map((p, i) =>
							i === 0 ? { ...p, curriculumId: clone.id } : p,
						),
					})
					.expect(200)
			).body;
			as("lead", fixture);
			await post(`cohorts/${repeatCohort.id}/schedule`)
				.send({ revision: 1, reason: "Test second cohort" })
				.expect(200);
			const repeatEnrollment = (
				await post("enrollments")
					.send({ ...reservation, scope: repeatCohort.offerings[0].scope })
					.expect(200)
			).body.id;
			await post("assignments")
				.send({
					...assignment,
					id: randomUUID(),
					enrollment: repeatEnrollment,
					due: timing.closes,
				})
				.expect(200);
			await post("assignments")
				.send({ ...assignment, id: randomUUID() })
				.expect(409);
			learner();
			const workspace = await agent
				.get(`/api/v1/learning/${enrollmentId}/projects`)
				.expect(200);
			expect(workspace.body[0].brief.title).toBe(project.body.title);
			expect(workspace.body).toHaveLength(1);
			expect((await path()).activities).toContainEqual(
				expect.objectContaining({
					id: assignment.id,
					due: timing.due,
					category: "task",
				}),
			);
			const draftPath = `assignments/${assignment.id}/submissions`;
			const projectDraft = {
				id: randomUUID(),
				revision: 0,
				items: [
					{
						position: 1,
						value: "https://github.com/example/synthetic",
						sha: "a".repeat(40),
					},
				],
				reflection: "I tested registration",
				disclosure: "No AI used",
			};
			await post(draftPath)
				.send({ ...projectDraft, items: [] })
				.expect(200);
			const submitPath = `submissions/${projectDraft.id}/submit`;
			await post(submitPath).send({ revision: 1 }).expect(422);
			const evidenceFile = randomUUID();
			await db.query(
				"insert into stored_objects(id,owner_id,scope_id,object_key,mime,bytes,checksum,state,curriculum,reviewed_at) values($1,$2,$3,$4,'application/pdf',100,$5,'ready',false,now())",
				[
					evidenceFile,
					reservation.userId,
					scope,
					`private/${evidenceFile}`,
					"a".repeat(64),
				],
			);
			await post(draftPath)
				.send({
					...projectDraft,
					revision: 1,
					items: [
						...projectDraft.items,
						{ position: 4, value: attachment, sha: "" },
					],
				})
				.expect(200);
			await post(submitPath).send({ revision: 2 }).expect(403);
			projectDraft.items.push({ position: 4, value: evidenceFile, sha: "" });
			await post(draftPath)
				.send({ ...projectDraft, revision: 2 })
				.expect(200);
			const sendProject = () =>
				post(submitPath).send({ revision: 3 }).expect(200);
			const [projectReceipt, retry] = await Promise.all([
				sendProject(),
				sendProject(),
			]);
			expect(projectReceipt.body).toEqual(retry.body);
			expect(
				(
					await db.query(
						"select submission_id from project_outbox where submission_id=$1",
						[projectDraft.id],
					)
				).rowCount,
			).toBe(1);
			await expect(
				db.query(
					"update project_submissions set revision=revision+1,evidence='{}' where id=$1",
					[projectDraft.id],
				),
			).rejects.toThrow("Immutable project submission");
			await post(draftPath)
				.send({ ...projectDraft, revision: 3 })
				.expect(409);
			await agent.get(`/api/v1/project-reviews/${scope}`).expect(403);
			current.mockResolvedValue({
				id: assignment.mentor,
				staffAuthorized: true,
				grants: [{ scope: fixture, role: "mentor" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			const inbox = await agent
				.get(`/api/v1/project-reviews/${scope}`)
				.expect(200);
			expect(inbox.body[0].rubric).toEqual(rubricInput.body);
			{
				await db.query(
					"insert into repository_bindings(assignment_id,installation,repository,full_name) values($1,'11','22','example/synthetic')",
					[assignment.id],
				);
				const key = randomBytes(32).toString("hex");
				vi.stubEnv("GITHUB_WEBHOOK_SECRET", key);
				const deliveryId = randomUUID();
				const push = (
					sha: string,
					secret = key,
					id = deliveryId,
					repository = 22,
				) => {
					const body = JSON.stringify({
						installation: { id: 11 },
						repository: { id: repository, full_name: "example/synthetic" },
						after: sha,
					});
					return request(app.getHttpServer())
						.post("/api/v1/webhooks/github")
						.set("Content-Type", "application/json")
						.set("X-GitHub-Event", "push")
						.set("X-GitHub-Delivery", id)
						.set(
							"X-Hub-Signature-256",
							"sha256=" +
								createHmac("sha256", secret).update(body).digest("hex"),
						)
						.send(body);
				};
				const metadata = () =>
					agent
						.get(`/api/v1/submissions/${projectDraft.id}/repository`)
						.query({ role: "mentor" });
				await push("a".repeat(40), "wrong").expect(401);
				await push("a".repeat(40), key, randomUUID(), 23).expect(204);
				await metadata().expect(200, [{ position: 1, observed: false }]);
				await push("a".repeat(40)).expect(204);
				await push("a".repeat(40)).expect(204);
				await push("b".repeat(40), key, randomUUID()).expect(204);
				expect(
					(
						await db.query(
							"select id from webhook_deliveries where repository='22'",
						)
					).rowCount,
				).toBe(2);
				await metadata().expect(200, [{ position: 1, observed: true }]);
			}
			const projectSign = vi
				.spyOn(app.get(R2), "get")
				.mockResolvedValue("https://objects.invalid/fixture");
			await post(`submissions/${projectDraft.id}/file`)
				.send({ file: attachment })
				.expect(404);
			await post(`submissions/${projectDraft.id}/file`)
				.send({ file: evidenceFile })
				.expect(200);
			expect(projectSign).toHaveBeenCalledExactlyOnceWith(
				`private/${evidenceFile}`,
			);
			projectSign.mockRestore();
			await post(`submissions/${projectDraft.id}/changes`)
				.send({ feedback: "Include QA results" })
				.expect(200);
			learner();
			const secondDraft = { ...projectDraft, id: randomUUID() };
			await post(draftPath).send(secondDraft).expect(200);
			as("lead", fixture);
			await post(`releases/${assignment.id}/close`)
				.send({ revision: 1, reason: "Deadline reached" })
				.expect(200);
			learner();
			await post(`submissions/${secondDraft.id}/submit`)
				.send({ revision: 1 })
				.expect(409);
			expect((await sendProject()).body.submitted).toEqual(
				projectReceipt.body.submitted,
			);
			as("lead", fixture);
			await post(`releases/${assignment.id}/open`)
				.send({ revision: 2, reason: "Approve revision" })
				.expect(200);
			learner();
			await post(`submissions/${secondDraft.id}/submit`)
				.send({ revision: 1 })
				.expect(200);
			const history = (
				await agent.get(`/api/v1/learning/${enrollmentId}/projects`).expect(200)
			).body[0].history;
			expect(history).toHaveLength(2);
			expect(history[0]).toMatchObject({
				id: projectDraft.id,
				feedback: "Include QA results",
			});
			expect(history[1]).toMatchObject({ attempt: 2, id: secondDraft.id });
			const reviewProject = (revision: number) =>
				post(`submissions/${secondDraft.id}/recommend`).send({
					revision,
					levels: rubricInput.body.criteria.map(() => 3),
					decision: "approved",
					feedback: "Verified project evidence",
				});
			const publishReview = (revision: number) =>
				post(`submissions/${secondDraft.id}/publish`).send({
					revision,
					reason: "Checked all criteria",
				});
			await reviewProject(0).expect(403);
			current.mockResolvedValue({
				id: assignment.mentor,
				staffAuthorized: true,
				grants: [{ scope: fixture, role: "mentor" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			await reviewProject(0).expect(200);
			await reviewProject(0).expect(409);
			await publishReview(1).expect(403);
			await post(`submissions/${secondDraft.id}/changes`)
				.send({ feedback: "Late request" })
				.expect(409);
			learner();
			const projectHistory = async () =>
				(
					await agent
						.get(`/api/v1/learning/${enrollmentId}/projects`)
						.expect(200)
				).body[0].history;
			expect(JSON.stringify(await projectHistory())).not.toContain(
				"Verified project evidence",
			);
			as("lead", other);
			await publishReview(1).expect(404);
			as("lead", fixture);
			const pendingPublication = (
				await agent.get(`/api/v1/project-publications/${scope}`).expect(200)
			).body[0];
			expect(pendingPublication.recommendation.score).toBe(75);
			expect(pendingPublication.previous[0].id).toEqual(projectDraft.id);
			await publishReview(1).expect(403);
			as("lead", fixture, gradingLead);
			await publishReview(2).expect(409);
			await publishReview(1).expect(200);
			await publishReview(1).expect(409);
			learner();
			expect((await projectHistory())[1].result).toMatchObject({
				score: 75,
				decision: "approved",
				feedback: "Verified project evidence",
			});
			as("lead", fixture);
			const catalogue = await agent
				.get(`/api/v1/projects?program=${fixture}`)
				.expect(200);
			expect(catalogue.body.items).toContainEqual(
				expect.objectContaining({
					id: project.id,
					state: "published",
					body: project.body,
				}),
			);
			await post("rubrics")
				.send({ ...rubricInput, revision: 1 })
				.expect(409);
			await post("assessments")
				.send({
					...testInput,
					id: mixedId,
					body: {
						...testInput.body,
						kind: "practical",
						rubric: rubricId,
						questions: [
							...testInput.body.questions,
							{
								id: written,
								skill: "Explanation",
								type: "long",
								choices: [],
								prompt: "Explain",
								points: 5,
							},
						],
					},
				})
				.expect(200);
			learner();
			const mixed = (
				await post(`assessments/${mixedId}/attempts`)
					.send({ enrollment: enrollmentId, request: randomUUID() })
					.expect(200)
			).body;
			await post(`attempts/${mixed.id}/submit`)
				.send({
					...draft,
					answers: { ...draft.answers, [written]: "Synthetic answer" },
				})
				.expect(200);
			as("lead", fixture);
			const reviewUrl = `reviews/${mixed.id}`;
			await post(`${reviewUrl}/assign`)
				.send({ scope, revision: 0, assignee: options.mentors[0].id })
				.expect(200);
			current.mockResolvedValue({
				id: options.mentors[0].id,
				staffAuthorized: true,
				grants: [{ scope: fixture, role: "mentor" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			const marks = {
				...review,
				revision: 1,
				marks: [{ id: written, levels: [3] }],
			};
			await post(`${reviewUrl}/evaluate`).send(marks).expect(403);
			await post(`${reviewUrl}/evaluate`)
				.send({ ...marks, action: "recommend" })
				.expect(200);
			as("lead", fixture, gradingLead);
			const recommendation = (
				await post(`${reviewUrl}/evidence`).send({ id: scope }).expect(200)
			).body;
			expect(recommendation.recommendation.marks).toEqual(marks.marks);
			expect(recommendation.draft).toBeNull();
			await post(`${reviewUrl}/evaluate`)
				.send({ ...marks, revision: 2, marks: [] })
				.expect(422);
			await post(`${reviewUrl}/evaluate`)
				.send({ ...marks, revision: 2 })
				.expect(200);
			learner();
			expect(
				(await available()).find((x: { id: string }) => x.id === mixedId)
					.history[0].score,
			).toBe(87.5);

			const sign = vi
				.spyOn(app.get(R2), "get")
				.mockResolvedValue("https://example.invalid/fixture");
			await download().expect(200);
			expect(sign).toHaveBeenCalledWith(`private/${attachment}`);
			sign.mockRestore();
			const visit = {
				idempotencyKey: randomUUID(),
				version: clone.id,
				enrollment: enrollmentId,
				lesson: lesson.id,
				resource: lesson.resources[0].id,
				revision: 0,
				action: "visit",
			};
			const sync = (...changes: unknown[]) =>
				post("learning/sync").send({ changes });
			await sync(visit).expect(200);
			await sync(visit).expect(200);
			expect((await path()).progress[0].confirmed).toBe(false);
			const confirmation = {
				...visit,
				revision: 1,
				action: "confirm",
				idempotencyKey: randomUUID(),
			};
			as("lead", fixture);
			await post(`releases/${activityId}/close`)
				.send({ revision: 2, reason: "Stop" })
				.expect(200);
			learner();
			expect((await sync(confirmation).expect(409)).body.code).toBe(
				"ACTIVITY_CLOSED",
			);
			as("lead", fixture);
			const team = randomUUID();
			const groupGrant = () =>
				post(`releases/${activityId}/overrides`).send({
					...timing,
					team,
					revision: 3,
					reason: "Team review",
				});
			await groupGrant().expect(404);
			await db.query(
				"insert into release_team_members(release_id,team_id,team_name,enrollment_id) values($1,$2,'Team A',$3)",
				[activityId, team, enrollmentId],
			);
			await groupGrant().expect(200);
			await groupGrant().expect(409);
			learner();
			expect((await path()).activities).toContainEqual(
				expect.objectContaining({ id: activityId, status: "open" }),
			);
			await db.query(
				"update release_team_members set removed_at=now() where team_id=$1",
				[team],
			);
			expect((await path()).activities).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: activityId, status: "closed" }),
					expect.objectContaining({ id: assignment.id, status: "open" }),
				]),
			);
			as("lead", fixture);
			await post(`releases/${activityId}/overrides`)
				.send({
					...timing,
					enrollment: enrollmentId,
					revision: 4,
					reason: "Make up",
				})
				.expect(200);
			learner();
			await sync(confirmation, {
				...visit,
				resource: undefined,
				action: "reflect",
				reflection: "Done",
				idempotencyKey: randomUUID(),
			}).expect(200);
			expect((await path()).lessons[0].complete).toBe(true);
			const checkId = randomUUID();
			await db.query(
				"insert into lesson_checks(id,release_id,assessment_version,criterion) values($1,$2,$3,'passed')",
				[checkId, activityId, randomUUID()],
			);
			expect((await path()).lessons[0]).toMatchObject({
				complete: false,
				checkState: "required",
			});
			await db.query(
				"insert into check_progress(check_id,enrollment_id,state) values($1,$2,'pending-review')",
				[checkId, enrollmentId],
			);
			expect((await path()).lessons[0]).toMatchObject({
				complete: false,
				checkState: "review",
			});
			as("mentor", scope);
			expect(
				(await agent.get(`/api/v1/enrollments/${enrollmentId}`).expect(200))
					.body.items[0].summary,
			).toMatchObject({ completed: 0, pendingReview: 1 });
			await db.query(
				"update check_progress set state='passed' where check_id=$1 and enrollment_id=$2",
				[checkId, enrollmentId],
			);
			learner();
			expect((await path()).lessons[0].complete).toBe(true);
			as("mentor", scope);
			await post("enrollments/export").send({ scope }).expect(403);
			const detail = (
				await agent.get(`/api/v1/enrollments/${enrollmentId}`).expect(200)
			).body.items[0];
			expect(detail.summary).toEqual({
				completed: 1,
				total: 1,
				blockers: 0,
				pendingReview: 0,
				overdue: 0,
			});
			expect(detail).not.toHaveProperty("reflection");
			as("lead", fixture);
			const exported = (
				await post("enrollments/export").send({ scope }).expect(200)
			).body.csv;
			expect(exported.split("\r\n")).toHaveLength(3);
			expect(exported).toContain("Verified email");
			expect(exported).not.toContain("Done");
			const third = (
				await post("versions")
					.send({
						trackId: pins[0].trackId,
						source: clone.id,
						body: { ...curriculum, title: "Synthetic third version" },
					})
					.expect(200)
			).body;
			await publish(third.id).expect(200);
			const upgrade = {
				...migration,
				source: clone.id,
				target: third.id,
				revision: 4,
			};
			const impact = (
				await post("migrations/preview").send(upgrade).expect(200)
			).body;
			expect(impact.progress).toBe(1);
			expect(impact.attempts).toBeGreaterThanOrEqual(0);
			await post("migrations/commit")
				.send({
					...commit,
					...upgrade,
					digest: impact.digest,
					idempotencyKey: randomUUID(),
				})
				.expect(200);
			const evidence = await db.query(
				"select version_id from resource_progress where enrollment_id=$1 and resource_id=$2 and confirmed_at is not null",
				[enrollmentId, lesson.resources[0].id],
			);
			expect(evidence.rows.map((r) => r.version_id).sort()).toEqual(
				[clone.id, third.id].sort(),
			);
			const recent = await agent
				.get("/api/v1/enrollments")
				.query({ state: "active", scope })
				.expect(200);
			expect(recent.body.activity).toHaveLength(7);
			expect(recent.body.activity[6].confirmed).toBeGreaterThan(0);
			const destination = pinned.offerings[1].scope;
			const endpoint = `enrollments/${enrollmentId}/transfer-preview`;
			as("mentor", scope);
			await post(endpoint).send({ destination }).expect(404);
			as("lead", fixture);
			const approved = (await post(endpoint).send({ destination }).expect(200))
				.body;
			expect(approved.completed.map((l: { id: string }) => l.id)).toEqual([
				lesson.id,
			]);
			const transfer = {
				action: "transfer",
				revision: 1,
				reason: "Equivalent learning objectives",
				destination,
			};
			const perform = (credit?: unknown) =>
				agent
					.patch(`/api/v1/enrollments/${enrollmentId}`)
					.set("Origin", origin())
					.send({ ...transfer, credit });
			await perform().expect(409);
			const credit = {
				source: approved.source,
				target: approved.target,
				matches: [{ from: lesson.id, to: lesson.id }],
			};
			await perform({
				...credit,
				matches: [{ from: randomUUID(), to: lesson.id }],
			}).expect(409);
			const moved = (await perform(credit).expect(200)).body.id;
			await perform(credit).expect(409);
			const targetRelease = (
				await post("releases")
					.send({ ...release, scope: destination, version: approved.target })
					.expect(200)
			).body.id;
			await post(`releases/${targetRelease}/open`)
				.send({ revision: 1, reason: "Assigned program" })
				.expect(200);
			current.mockResolvedValue({
				id: reservation.userId,
				staffAuthorized: false,
				grants: [{ scope: destination, role: "learner" }],
			} as Awaited<ReturnType<SessionService["current"]>>);
			const credited = (
				await agent.get(`/api/v1/learning/${moved}`).expect(200)
			).body;
			expect(credited.lessons[0].complete).toBe(true);
			expect(credited.reflections).toEqual([]);
			expect(credited.progress).toEqual([]);
			await agent.get(`/api/v1/learning/${enrollmentId}`).expect(404);
			expect(
				(
					await db.query(
						"select 1 from lesson_reflections where enrollment_id=$1 and version_id=$2",
						[enrollmentId, clone.id],
					)
				).rowCount,
			).toBe(1);
			as("lead", fixture, gradingLead);
			await post("cohorts")
				.send({ ...plan, offerings: pins })
				.expect(422);
			expect(
				(
					await agent.get("/api/v1/cohorts?state=cancelled").expect(200)
				).body.items.some((row: { id: string }) => row.id === cohort.id),
			).toBe(true);
			await agent.get(`/api/v1/programs/${other}`).expect(404);
			const data = {
				...programs,
				programId: fixture,
				competencies: ["Planning"],
			};
			await post("tracks")
				.send({ ...data, programId: other })
				.expect(404);
			const track = (await post("tracks").send(data).expect(200)).body;
			await post("tracks").send(data).expect(409);
			const list = await agent
				.get(`/api/v1/tracks?programId=${fixture}`)
				.expect(200);
			expect(list.body.items.length).toBeGreaterThanOrEqual(4);
			const edit = {
				name: "Updated",
				description: "",
				revision: 1,
				competencies: ["Planning"],
			};
			const patch = () =>
				agent
					.patch(`/api/v1/tracks/${track.id}`)
					.set("Origin", origin())
					.send(edit);
			await patch().expect(200);
			await patch().expect(409);
			await post(`tracks/${track.id}/archive`)
				.send({ reason: "End fixture", revision: 2 })
				.expect(200);
			expect(
				(await agent.get(`/api/v1/tracks/${track.id}`).expect(200)).body
					.archived,
			).toBe(true);
			expect(
				(
					await agent
						.get(
							"/api/v1/tracks?programId=" +
								fixture +
								"&status=active&q=" +
								data.code,
						)
						.expect(200)
				).body.items,
			).toEqual([]);
			as("mentor", fixture);
			await agent.get("/api/v1/programs").expect(403);
			as("admin", fixture);
			await post(`programs/${other}/archive`)
				.send({ reason: "End fixture", revision: 2 })
				.expect(200);
			await post("tracks")
				.send({ ...data, programId: other })
				.expect(409);
			// Use the existing active cohort after the roster-count assertions.
			as("lead", fixture);
			const tracks: EntryTrack[] = [];
			for (const offering of pinned.offerings) {
				const primary = offering.scope === scope;
				const version = primary ? third.id : offering.curriculumId;
				const assessment = randomUUID();
				await post("assessments")
					.send({
						...testInput,
						scope: offering.scope,
						version,
						id: assessment,
					})
					.expect(200);
				tracks.push({
					scope: offering.scope,
					version,
					assessment,
					question: itemId,
				});
			}
			expect(tracks).toHaveLength(3);
			await exerciseEntry(app, tracks, () => current.mockRestore());
			// All three sign-ins share the same loopback rate window with the next test.
			await new Promise((resolve) => setTimeout(resolve, 10_100));
		} finally {
			current.mockRestore();
			await app.close();
		}
	}, 60000);
	it("claims an invitation atomically, verifies, signs in and revokes scoped access", async () => {
		const app = await createApp();
		await app.listen(0, "127.0.0.1");
		const { pool } = app.get(DatabaseService).db;
		const email = `${randomUUID()}@example.invalid`;
		const raw = token();
		const scope = "00000000-0000-4000-8000-000000000001";
		const creator = "00000000-0000-4000-8000-000000000015";
		const agent = request.agent(app.getHttpServer());
		const post = (path: string) => agent.post(path).set("Origin", origin());
		const claim = {
			email,
			name: "Synthetic Learner",
			password: token(),
			timezone: "Africa/Lagos",
			deviceReady: true,
			policy: "v1",
			token: raw,
			challenge: "test",
		};
		const mail = app.get(MailService);
		const sent = new Map<string, string>();
		const delivery = vi
			.spyOn(mail, "deliver")
			.mockImplementation(async (to, kind, _locale, link, id) => {
				sent.set(to + kind, link);
				return id;
			});
		vi.spyOn(app.get(Turnstile), "check").mockResolvedValue();
		try {
			await pool.query(
				"insert into invitations(email,role,scope_id,token_hash,expires_at,created_by) values($1,'learner',$2,$3,now()+interval '1 hour',$4)",
				[email, scope, hash(raw), creator],
			);
			await post("/api/auth/sign-up/email").send({}).expect(404);
			// Public signup and other unknown routes share the same bounded bucket.
			for (let n = 1; n < 10; n++)
				await post("/api/auth/unknown").send({}).expect(404);
			await post("/api/auth/unknown").send({}).expect(429);
			await pool.query(
				"update invitations set expires_at=now()-interval '1 minute' where token_hash=$1",
				[hash(raw)],
			);
			await post("/api/v1/invitations/accept").send(claim).expect(403);
			await pool.query(
				"update invitations set expires_at=now()+interval '1 hour' where token_hash=$1",
				[hash(raw)],
			);
			await post("/api/v1/invitations/accept")
				.send({ ...claim, email: "other@example.invalid" })
				.expect(403);
			await post("/api/v1/invitations/accept").send(claim).expect(200);
			await post("/api/v1/invitations/accept").send(claim).expect(403);
			for (let i = 0; i < 20 && (await mail.dispatch()); i++) {}
			const verify = new URL(sent.get(`${email}verify`) as string);
			await post("/api/auth/verify-email")
				.send({
					token: new URLSearchParams(verify.hash.slice(1)).get("verify"),
				})
				.expect(200);
			await post("/api/auth/verify-email")
				.send({
					token: new URLSearchParams(verify.hash.slice(1)).get("verify"),
				})
				.expect(401);
			const login = await post("/api/auth/sign-in/email")
				.send({ email, password: claim.password, challenge: "test" })
				.expect(200);
			const url = `${(await app.getUrl()).replace("http:", "ws:")}/api/v1/chat`;
			const guest = new WebSocket(url, { origin: origin() });
			await expect(once(guest, "open")).rejects.toThrow("401");
			const cookies: unknown = login.get("set-cookie");
			const cookie = (Array.isArray(cookies) ? cookies : [cookies])
				.filter((value): value is string => typeof value === "string")
				.map((x) => x.split(";")[0])
				.join("; ");
			if (!cookie) throw Error("Missing synthetic session");
			const verified = new WebSocket(url, {
				origin: origin(),
				headers: { cookie },
			});
			await once(verified, "open");
			verified.close();
			await once(verified, "close");
			const me = await agent.get("/api/v1/me").expect(200);
			expect(me.body.features).toBeUndefined();
			const configured = await agent
				.get("/api/v1/me")
				.set("Accept", "application/json; features=1")
				.expect(200);
			expect(configured.body.features).toEqual({
				talent: true,
				graduation: true,
				certificates: true,
			});
			expect(me.body.grants).toMatchObject([{ scope, role: "learner" }]);
			await agent.get("/api/v1/access?kind=invitations").expect(403);
			await agent
				.patch("/api/v1/me")
				.set("Origin", origin())
				.send({ theme: "dark", locale: "en", timezone: "Africa/Lagos" })
				.expect(200);
			expect((await agent.get("/api/v1/me").expect(200)).body.theme).toBe(
				"dark",
			);
			const r2 = app.get(R2);
			vi.spyOn(r2, "put").mockResolvedValue("https://objects.invalid/test");
			const item = {
				scope,
				mime: "application/pdf",
				bytes: 25,
				checksum: hash("test"),
			};
			await post("/api/v1/files/initiate")
				.send({ ...item, scope: randomUUID() })
				.expect(403);
			await post("/api/v1/files/initiate")
				.send({ ...item, mime: "image/svg+xml" })
				.expect(422);
			await post("/api/v1/files/initiate")
				.send({ ...item, bytes: 25_000_001 })
				.expect(422);
			vi.stubEnv("FILE_USER_BYTES", "30");
			const file = await post("/api/v1/files/initiate").send(item).expect(200);
			await post("/api/v1/files/initiate").send(item).expect(409);
			vi.stubEnv("FILE_USER_BYTES", "250000000");
			const head = vi.spyOn(r2, "head").mockResolvedValue({
				$metadata: {},
				ContentLength: 25,
				ContentType: item.mime,
				Metadata: { sha256: item.checksum },
			});
			const resource = `/api/v1/files/${file.body.id}`;
			for (let i = 0; i < 2; i++)
				expect(
					(await post(`${resource}/complete`).send({}).expect(200)).body.state,
				).toBe("quarantine");
			await post(`${resource}/attach`).send({}).expect(409);
			await post(`${resource}/download-url`).send({}).expect(403);
			for (const mismatch of [
				{ ContentLength: item.bytes + 1 },
				{ ContentType: "text/html" },
				{ Metadata: { sha256: hash("different") } },
			]) {
				const pending = await post("/api/v1/files/initiate")
					.send(item)
					.expect(200);
				const path = `/api/v1/files/${pending.body.id}`;
				head.mockResolvedValueOnce({
					$metadata: {},
					ContentLength: item.bytes,
					ContentType: item.mime,
					Metadata: { sha256: item.checksum },
					...mismatch,
				});
				expect(
					(await post(`${path}/complete`).send({}).expect(200)).body.state,
				).toBe("rejected");
				await post(`${path}/attach`).send({}).expect(409);
				await post(`${path}/download-url`).send({}).expect(403);
			}
			const orphan = token(),
				attached = token();
			await pool.query(
				`insert into stored_objects(owner_id,scope_id,object_key,state,mime,bytes,checksum,created_at,reviewed_at,attached_at)
values($1,$2,$3,'pending',$5,25,$6,now()-interval '2 days',null,null),
($1,$2,$4,'ready',$5,25,$6,now()-interval '2 days',now(),now())`,
				[me.body.id, scope, orphan, attached, item.mime, item.checksum],
			);
			const remove = vi
				.spyOn(r2, "remove")
				.mockResolvedValue({ $metadata: {} });
			await app.get(FilesService).cleanup();
			expect(remove).toHaveBeenCalledWith(orphan);
			expect(remove).not.toHaveBeenCalledWith(attached);
			expect(
				(
					await pool.query(
						"select object_key from stored_objects where object_key in ($1,$2)",
						[orphan, attached],
					)
				).rows,
			).toEqual([{ object_key: attached }]);
			await post("/api/v1/roles/grants")
				.send({ role: "admin", scope, userId: me.body.id, reason: "denied" })
				.expect(403);
			await pool.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'lead',$2)",
				[me.body.id, scope],
			);
			const invitation = {
				email: `${randomUUID()}@example.invalid`,
				scope,
				role: "learner",
				idempotencyKey: randomUUID(),
			};
			await post("/api/v1/invitations").send(invitation).expect(403);
			const setup = await post("/api/auth/two-factor/enable")
				.send({ password: claim.password })
				.expect(200);
			const secret =
				new URL(setup.body.totpURI).searchParams.get("secret") ?? "";
			const code = await createOTP(base32.decode(secret)).totp();
			await post("/api/auth/two-factor/verify-totp").send({ code }).expect(200);
			const invite = await post("/api/v1/invitations")
				.send(invitation)
				.expect(200);
			expect(
				(await post("/api/v1/invitations").send(invitation).expect(200)).body
					.id,
			).toBe(invite.body.id);
			await post("/api/v1/invitations")
				.send({ ...invitation, scope: randomUUID() })
				.expect(403);
			await post(`/api/v1/invitations/${invite.body.id}/revoke`)
				.send({})
				.expect(200);
			const list = (
				await agent.get("/api/v1/access?kind=invitations").expect(200)
			).body;
			expect(list.rows).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: invite.body.id, state: "revoked" }),
				]),
			);
			expect(list.scopes).toEqual([
				expect.objectContaining({ id: scope, roles: ["learner"] }),
			]);
			const csv = await post("/api/v1/invitations/preview")
				.send({
					csv: `email,role,scope\n${invitation.email},learner,${scope}\ninvalid,learner,${scope}`,
				})
				.expect(200);
			expect(csv.body.rows.map((r: { valid: boolean }) => r.valid)).toEqual([
				true,
				false,
			]);
			await pool.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'admin','00000000-0000-4000-8000-000000000005')",
				[me.body.id],
			);
			await post("/api/v1/roles/grants")
				.send({
					role: "mentor",
					scope,
					userId: me.body.id,
					reason: "Block self elevation",
				})
				.expect(403);
			expect(
				(await agent.get("/api/v1/access?kind=grants").expect(200)).body.rows
					.length,
			).toBeGreaterThan(0);
			await post("/api/v1/invitations")
				.send({
					...invitation,
					email,
					role: "mentor",
					idempotencyKey: randomUUID(),
				})
				.expect(403);
			const review = {
				verifiedMime: item.mime,
				checksum: item.checksum,
				approved: true,
				reason: "Synthetic isolated verification",
			};
			await post(`${resource}/review`).send(review).expect(403);
			const foreign = await pool.query(
				"insert into stored_objects(owner_id,scope_id,object_key,state,mime,bytes,checksum) values($1,$2,$3,'quarantine',$4,25,$5) returning id",
				[
					"00000000-0000-4000-8000-000000000011",
					scope,
					token(),
					item.mime,
					item.checksum,
				],
			);
			const other = `/api/v1/files/${foreign.rows[0].id}`;
			expect(
				(await post(`${other}/review`).send(review).expect(200)).body.state,
			).toBe("ready");
			await post(`${other}/download-url`).send({}).expect(403);
			// Exercise the actual staff-generated invitation through a separate browser session.
			const learner = request.agent(app.getHttpServer());
			const act = (path: string) => learner.post(path).set("Origin", origin());
			const nextEmail = `${randomUUID()}@example.invalid`;
			const password = token();
			async function issue(scopeId: string) {
				await post("/api/v1/invitations")
					.send({
						...invitation,
						email: nextEmail,
						scope: scopeId,
						idempotencyKey: randomUUID(),
					})
					.expect(200);
				await mail.drain();
				return new URLSearchParams(
					new URL(sent.get(`${nextEmail}invite`) as string).hash.slice(1),
				).get("token");
			}
			const learnerClaim = {
				...claim,
				email: nextEmail,
				password,
				token: await issue(scope),
			};
			await act("/api/v1/invitations/accept").send(learnerClaim).expect(200);
			await mail.drain();
			await act("/api/auth/verify-email")
				.send({
					token: new URLSearchParams(
						new URL(sent.get(`${nextEmail}verify`) as string).hash.slice(1),
					).get("verify"),
				})
				.expect(200);
			await act("/api/auth/sign-in/email")
				.send({ email: nextEmail, password, challenge: "test" })
				.expect(200);
			const second = "00000000-0000-4000-8000-000000000002";
			const additional = await issue(second);
			await act("/api/v1/invitations/accept")
				.send({ ...learnerClaim, token: additional, password: undefined })
				.expect(200);
			const joined = (await learner.get("/api/v1/me").expect(200)).body;
			expect(joined.grants).toHaveLength(2);
			const scopedPath = (id: string) => `/api/v1/roles/grants/${id}/suspend`;
			const suspension = { reason: "Synthetic access pause" };
			const firstGrant = joined.grants[0].id;
			const secondGrant = joined.grants[1].id;
			await act(scopedPath(firstGrant)).send(suspension).expect(403);
			await post(scopedPath(firstGrant)).send({ reason: "   " }).expect(422);
			await post(scopedPath(secondGrant)).send(suspension).expect(403);
			await post(scopedPath(me.body.grants[0].id)).send(suspension).expect(403);
			// Drop the test actor's admin grant. Only its first scope has a lead assignment.
			await pool.query(
				"update role_grants set revoked_at=now() where user_id=$1 and role='admin' and revoked_at is null",
				[me.body.id],
			);
			await post(`/api/v1/members/${joined.id}/suspend`)
				.send(suspension)
				.expect(403);
			const leadList = (
				await agent.get("/api/v1/access?kind=grants").expect(200)
			).body.rows;
			expect(leadList).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: firstGrant, state: "active" }),
				]),
			);
			expect(leadList).not.toEqual(
				expect.arrayContaining([expect.objectContaining({ id: secondGrant })]),
			);
			for (let attempt = 0; attempt < 2; attempt++)
				await post(scopedPath(firstGrant))
					.send(suspension)
					.expect(200, { id: firstGrant });
			expect((await learner.get("/api/v1/me").expect(200)).body.grants).toEqual(
				[expect.objectContaining({ scope: second })],
			);
			await act("/api/v1/files/initiate").send(item).expect(403);
			await act("/api/v1/files/initiate")
				.send({ ...item, scope: second })
				.expect(200);
			expect(
				(await agent.get("/api/v1/access?kind=grants").expect(200)).body.rows,
			).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: firstGrant, state: "scopeSuspended" }),
				]),
			);
			await pool.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'admin','00000000-0000-4000-8000-000000000005')",
				[me.body.id],
			);
			await post(`/api/v1/roles/grants/${joined.grants[0].id}/revoke`)
				.send({ reason: "Synthetic scoped revocation" })
				.expect(200);
			await act("/api/v1/files/initiate").send(item).expect(403);
			await post(`/api/v1/members/${joined.id}/suspend`)
				.send({ reason: "Synthetic suspension" })
				.expect(200);
			await learner.get("/api/v1/me").expect(401);
			await act("/api/auth/sign-in/email")
				.send({ email: nextEmail, password, challenge: "test" })
				.expect(401);
			const newPassword = token();
			await post("/api/auth/request-password-reset")
				.send({ email, challenge: "test" })
				.expect(202);
			delivery.mockRejectedValueOnce(Error("temporary outage"));
			await mail.dispatch();
			const pending = await pool.query(
				"update email_outbox set next_at=now() where recipient=$1 and kind='reset' and status='pending' returning id",
				[email],
			);
			expect(pending.rowCount).toBe(1);
			await mail.dispatch();
			const reset = new URL(sent.get(`${email}reset`) as string);
			const resetToken = new URLSearchParams(reset.hash.slice(1)).get("token");
			await post("/api/auth/reset-password")
				.send({ token: resetToken, newPassword, challenge: "test" })
				.expect(200);
			await agent.get("/api/v1/me").expect(401);
			// Both user agents share loopback. Respect Better Auth's three sign-ins per ten seconds.
			await new Promise((resolve) => setTimeout(resolve, 10100));
			const challenge = await post("/api/auth/sign-in/email")
				.send({ email, password: newPassword, challenge: "test" })
				.expect(200);
			expect(challenge.body.mfa).toBe(true);
			await post("/api/auth/two-factor/verify-backup-code")
				.send({ code: setup.body.backupCodes[0] })
				.expect(200);
			expect((await agent.get("/api/v1/me").expect(200)).body.verifiedMfa).toBe(
				true,
			);
			const secretBytes = randomBytes(32);
			{
				const key = randomBytes(32).toString("hex");
				vi.stubEnv("CRON_ORPHAN_CLEANUP_SECRET", key);
				const job = (name: string, secret = key) =>
					request(app.getHttpServer())
						.post(`/api/v1/internal/jobs/${name}`)
						.set("Authorization", `Bearer ${secret}`);
				await job("orphan-cleanup", "wrong").expect(401);
				await job("orphan-cleanup?test=1").expect(400);
				await job("invalid").expect(403);
				const batch = await Promise.all([
					job("orphan-cleanup").expect(200),
					job("orphan-cleanup").expect(200),
				]);
				expect(batch.filter((x) => x.body.claimed)).toHaveLength(1);
				await pool.query(
					"update job_runs set status='running',expires_at=now()-interval '1 second' where job='orphan-cleanup'",
				);
				expect((await job("orphan-cleanup").expect(200)).body.claimed).toBe(
					true,
				);
				for (const [name, variable] of [
					["reminders", "CRON_REMINDERS_SECRET"],
					["risk-rollup", "CRON_RISK_ROLLUP_SECRET"],
					["outbox-recovery", "CRON_OUTBOX_SECRET"],
				]) {
					const scoped = randomBytes(32).toString("hex");
					vi.stubEnv(variable, scoped);
					await job(name).expect(401);
					if (name === "outbox-recovery") {
						const capture = vi.mocked(Sentry.captureException).mockClear();
						const enabled = vi
							.mocked(Sentry.isInitialized)
							.mockReturnValue(true);
						const failed = vi
							.spyOn(app.get(MailService), "dispatch")
							.mockRejectedValueOnce(Error("Synthetic recovery failure"))
							.mockImplementationOnce(async () => {
								await pool.query(
									"update job_runs set expires_at=now()-interval '1 second' where job=$1",
									[name],
								);
								return false;
							});
						try {
							await job(name, scoped).expect(503);
							expect(capture).toHaveBeenCalledTimes(1);
							expect(JSON.stringify(capture.mock.calls)).not.toContain(scoped);
							await job(name, scoped).expect(503);
							expect(
								(
									await pool.query("select status from job_runs where job=$1", [
										name,
									])
								).rows[0].status,
							).toBe("failed");
						} finally {
							failed.mockRestore();
							enabled.mockReturnValue(false);
						}
					}
					expect((await job(name, scoped).expect(200)).body.claimed).toBe(true);
					expect((await job(name, scoped).expect(200)).body.claimed).toBe(
						false,
					);
				}
			}
			vi.stubEnv(
				"RESEND_WEBHOOK_SECRET",
				`whsec_${secretBytes.toString("base64")}`,
			);
			vi.stubEnv("RESEND_API_KEY", "fixture");
			const eventId = randomUUID();
			const timestamp = String(Math.floor(Date.now() / 1000));
			const payload = JSON.stringify({
				type: "email.bounced",
				data: { email_id: pending.rows[0].id },
			});
			const delivered = JSON.stringify({
				type: "email.delivered",
				data: { email_id: pending.rows[0].id },
			});
			const message = randomUUID();
			for (let n = 0; n < 2; n++)
				await agent
					.post("/api/webhooks/resend")
					.set("Content-Type", "application/json")
					.set("svix-id", message)
					.set("svix-timestamp", timestamp)
					.set(
						"svix-signature",
						"v1," +
							createHmac("sha256", secretBytes)
								.update([message, timestamp, delivered].join("."))
								.digest("base64"),
					)
					.send(delivered)
					.expect(204);
			expect(
				(
					await pool.query(
						"select kind from email_deliveries where event_id=$1",
						[message],
					)
				).rows,
			).toEqual([{ kind: "email.delivered" }]);
			const signature = createHmac("sha256", secretBytes)
				.update([eventId, timestamp, payload].join("."))
				.digest("base64");
			const callback = () =>
				agent
					.post("/api/webhooks/resend")
					.set("Content-Type", "application/json")
					.set("svix-id", eventId)
					.set("svix-timestamp", timestamp);
			await callback()
				.set("svix-signature", "v1,invalid")
				.send(payload)
				.expect(401);
			for (let i = 0; i < 2; i++)
				await callback()
					.set("svix-signature", `v1,${signature}`)
					.send(payload)
					.expect(204);
			expect(
				(
					await pool.query("select 1 from email_suppressions where email=$1", [
						email,
					])
				).rowCount,
			).toBe(1);
			await pool.query(
				"update role_grants set revoked_at=now() where user_id=$1",
				[me.body.id],
			);
			expect((await agent.get("/api/v1/me").expect(200)).body.grants).toEqual(
				[],
			);
			await post("/api/auth/sign-out").send({}).expect(200);
			await agent.get("/api/v1/me").expect(401);
			expect(delivery).toHaveBeenCalled();
			expect(app.get(SessionService)).toBeDefined();
		} finally {
			vi.restoreAllMocks();
			vi.unstubAllEnvs();
			await app.close();
		}
	}, 60000);
});
