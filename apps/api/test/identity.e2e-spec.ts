import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import request from "supertest";
import { vi } from "vitest";
import { origin } from "../src/auth.js";
import { createApp } from "../src/bootstrap.js";
import { DatabaseService, hash, token } from "../src/database.js";
import { FilesService } from "../src/modules/files/files.service.js";
import { R2 } from "../src/modules/files/r2.js";
import { SessionService } from "../src/modules/identity/session.service.js";
import { Turnstile } from "../src/modules/identity/turnstile.js";
import { MailService } from "../src/modules/mail/mail.module.js";

const local = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
const isolated =
	local &&
	local.hostname === "127.0.0.1" &&
	local.pathname === "/dexta_test" &&
	!local.search &&
	process.env.NODE_ENV === "test";
describe.runIf(!!isolated)("Isolated identity workflow", () => {
	it("scopes catalogue writes and retains archived history", async () => {
		const app = await createApp();
		await app.init();
		const agent = request.agent(app.getHttpServer());
		const post = (path: string) =>
			agent.post(`/api/v1/${path}`).set("Origin", origin());
		const fixture = "00000000-0000-4000-8000-000000000006";
		const user = "00000000-0000-4000-8000-000000000015";
		const current = vi.spyOn(app.get(SessionService), "current");
		const as = (role: string, scope: string) =>
			current.mockResolvedValue({
				id: user,
				staffAuthorized: true,
				grants: [{ scope, role }],
			} as Awaited<ReturnType<SessionService["current"]>>);
		try {
			as("admin", "00000000-0000-4000-8000-000000000005");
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
			const enrollment = claims.find((r) => r.status === 200)?.body.id;
			const change = (action: string, revision: number) =>
				agent
					.patch(`/api/v1/enrollments/${enrollment}`)
					.set("Origin", origin())
					.send({ action, revision, reason: "Test roster" });
			await change("suspend", 1).expect(200);
			await change("reinstate", 2).expect(200);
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
			as("mentor", reservation.scope);
			await agent.get(`/api/v1/enrollments/${enrollment}`).expect(200);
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
			const pins = [];
			for (const offer of plan.offerings) {
				const create = async (body: unknown) =>
					(
						await post("versions")
							.send({ trackId: offer.trackId, body })
							.expect(200)
					).body.id;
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
			await post(`cohorts/${pinned.id}/schedule`)
				.send({ revision: 1, reason: "Fixture schedule" })
				.expect(200);
			await post(`cohorts/${pinned.id}/activate`)
				.send({ revision: 2, reason: "Fixture launch" })
				.expect(200);
			const original = pins[0].curriculumId;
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
			await agent.get(`/api/v1/versions/${clone.id}`).expect(403);
			as("lead", fixture);
			await post(`releases/${activityId}/open`)
				.send({ revision: 1, reason: "Publish" })
				.expect(200);
			learner();
			expect(JSON.stringify(await path())).not.toContain("Staff only");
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
			await post(reviewPath).send(review).expect(200);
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
				await post("reviews/queue").send(queueInput).expect(200)
			).body;
			expect(leadQueue.total).toBe(1);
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
				(await post("reviews/queue").send(queueInput).expect(200)).body.total,
			).toBe(0);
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
			as("lead", fixture);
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
			as("lead", fixture);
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
			expect((await path()).activities[0].status).toBe("open");
			await db.query(
				"update release_team_members set removed_at=now() where team_id=$1",
				[team],
			);
			expect((await path()).activities[0].status).toBe("closed");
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
			as("lead", fixture);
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
		} finally {
			current.mockRestore();
			await app.close();
		}
	});
	it("claims an invitation atomically, verifies, signs in and revokes scoped access", async () => {
		const app = await createApp();
		await app.init();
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
			await post("/api/auth/sign-in/email")
				.send({ email, password: claim.password, challenge: "test" })
				.expect(200);
			const me = await agent.get("/api/v1/me").expect(200);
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
