import { randomUUID } from "node:crypto";
import request from "supertest";
import { vi } from "vitest";
import { origin } from "../src/auth.js";
import { createApp } from "../src/bootstrap.js";
import { DatabaseService } from "../src/database.js";
import {
	type Actor,
	SessionService,
} from "../src/modules/identity/session.service.js";

const url = new URL(
	process.env.DATABASE_URL || "postgresql://localhost/unused",
);
const isolated =
	url.hostname === "127.0.0.1" &&
	url.pathname === "/dexta_test" &&
	!url.search &&
	process.env.NODE_ENV === "test";
describe.runIf(isolated)("Bulk enrollment", () => {
	it("reviews the complete scoped set, protects capacity and records each seat exactly once", async () => {
		const app = await createApp();
		await app.listen(0, "127.0.0.1");
		try {
			const db = app.get(DatabaseService).db.pool;
			const agent = request.agent(app.getHttpServer());
			const actor = "00000000-0000-4000-8000-000000000015";
			const program = "00000000-0000-4000-8000-000000000006";
			const cohort = randomUUID(),
				scope = randomUUID(),
				tag = randomUUID();
			await db.query(
				"insert into cohorts(id,program_id,name,start_date,end_date,capacity,state) values($1,$2,'Synthetic selection',current_date,current_date+29,12,'active')",
				[cohort, program],
			);
			await db.query(
				"insert into access_scopes(id,kind,label) values($1,'cohort-track','Synthetic offering')",
				[scope],
			);
			await db.query(
				"insert into cohort_tracks(id,cohort_id,track_id,capacity) select $1,$2,id,11 from tracks where program_id=$3 order by id limit 1",
				[scope, cohort, program],
			);
			await db.query(
				`with accounts as (
 insert into "user"(name,email,email_verified,updated_at)
 select 'Test '||i,$1||'-'||i||'@example.invalid',true,now() from generate_series(1,13)i returning id
 ) insert into profiles(user_id,timezone,policy_version,device_ready) select id,'Africa/Lagos','v1',true from accounts`,
				[tag],
			);
			const session = vi.spyOn(app.get(SessionService), "current");
			const as = (role: string, grant = program) =>
				session.mockResolvedValue({
					id: actor,
					staffAuthorized: true,
					grants: [{ role, scope: grant }],
				} as Actor);
			const filter = { q: tag, unassigned: true };
			const all = { scope, filters: [filter], include: [], exclude: [] };
			const preview = (selection: object, after?: string, unassigned = true) =>
				agent
					.post("/api/v1/enrollments/preview")
					.set("Origin", origin())
					.send({
						selection,
						filter: { q: tag, unassigned },
						size: "10",
						selectedOnly: true,
						after,
					});
			const commit = (selection: object, revision: string) =>
				agent
					.post("/api/v1/enrollments/bulk")
					.set("Origin", origin())
					.send({ selection, revision, reason: "Synthetic cohort admission" });
			as("admin");
			const first = (await preview(all).expect(200)).body;
			expect(first).toMatchObject({ count: 13, available: 11, matching: 13 });
			expect(first.rows).toHaveLength(10);
			const second = (await preview(all, first.next).expect(200)).body;
			expect(second.rows).toHaveLength(3);
			expect(second.revision).toBe(first.revision);
			expect(
				(await commit(all, first.revision).expect(409)).body.fieldErrors
					.selection,
			).toEqual(["insufficientSeats"]);
			const excluded = second.rows
				.slice(1)
				.map((row: { id: string }) => row.id);
			const group = { ...all, exclude: excluded };
			const review = (await preview(group).expect(200)).body;
			expect(review.count).toBe(11);
			await preview({ ...all, include: [excluded[0], excluded[0]] }).expect(
				422,
			);
			await commit(group, first.revision).expect(409);
			const explicit = { ...all, filters: [], include: excluded };
			as("mentor", scope);
			await commit(group, review.revision).expect(403);
			as("lead");
			await preview(all).expect(403);
			await preview(explicit, undefined, false).expect(409);
			await db.query(
				"insert into role_grants(scope_id,user_id,role) select $1,unnest($2::uuid[]),'learner'",
				["00000000-0000-4000-8000-000000000001", excluded],
			);
			as("lead", "00000000-0000-4000-8000-000000000001");
			await preview(explicit, undefined, false).expect(403);
			as("admin");
			const writes = await Promise.all([
				commit(group, review.revision),
				commit(group, review.revision),
			]);
			expect(writes.map((r) => r.status).sort()).toEqual([200, 409]);
			expect(writes.find((r) => r.status === 200)?.body).toEqual({ count: 11 });
			const duplicate = { ...all, filters: [], include: [first.rows[0].id] };
			expect(
				(await preview(duplicate).expect(409)).body.fieldErrors.selection,
			).toEqual(["alreadyEnrolled"]);
			const remaining = (await preview(explicit).expect(200)).body;
			expect(
				(await commit(explicit, remaining.revision).expect(409)).body
					.fieldErrors.selection,
			).toEqual(["trackFull"]);
			await db.query("update cohorts set capacity=11 where id=$1", [cohort]);
			expect(
				(await commit(explicit, remaining.revision).expect(409)).body
					.fieldErrors.selection,
			).toEqual(["cohortFull"]);
			await db.query("update cohorts set capacity=12 where id=$1", [cohort]);
			const evidence = await db.query(
				`select e.id from enrollments e join audit_events a on a.target_id=e.id
 join role_grants g on g.user_id=e.user_id and g.scope_id=e.scope_id and g.role='learner'
 where e.scope_id=$1 and a.action='enroll' and a.actor_id=$2 and a.reason='Synthetic cohort admission'`,
				[scope, actor],
			);
			expect(evidence.rowCount).toBe(11);
			const list = (sort: string, after?: string) =>
				agent
					.get("/api/v1/enrollments")
					.query({ scope, size: "10", sort, after });
			for (const sort of ["name", "-name", "track", "-state"]) {
				const first = (await list(sort).expect(200)).body;
				const last = (await list(sort, first.next).expect(200)).body;
				expect(first.items).toHaveLength(10);
				expect(last.next).toBeNull();
				const rows: { id: string; name: string }[] = [
					...first.items,
					...last.items,
				];
				expect(new Set(rows.map((r) => r.id))).toEqual(
					new Set(evidence.rows.map((r) => r.id)),
				);
				if (sort.endsWith("name")) {
					const names = rows.map((r) => r.name);
					const sorted = [...names].sort();
					expect(names).toEqual(sort === "name" ? sorted : sorted.reverse());
				}
			}
			await list("unavailable").expect(422);
			const access = (kind: string, after?: string) =>
				agent.get("/api/v1/access").query({
					kind,
					q: tag,
					role: "learner",
					sort: "email",
					size: "10",
					after,
				});
			const accessPage = (await access("grants").expect(200)).body;
			expect(accessPage.rows).toHaveLength(10);
			expect(
				(await access("grants", accessPage.next).expect(200)).body.rows.length,
			).toBeGreaterThan(0);
			expect((await access("invitations").expect(200)).body.rows).toHaveLength(
				0,
			);
			for (const endpoint of ["cohorts", "programs", "tracks"]) {
				await agent
					.get(`/api/v1/${endpoint}`)
					.query({
						sort: "-name",
						programId: endpoint === "tracks" ? program : undefined,
					})
					.expect(200);
			}
			const download = (ids: string[]) =>
				agent
					.post("/api/v1/enrollments/export")
					.set("Origin", origin())
					.send({ scope, ids });
			const ids = evidence.rows.slice(0, 2).map((x) => x.id);
			expect(
				(await download(ids).expect(200)).body.csv.trim().split("\r\n"),
			).toHaveLength(3);
			await download([...ids, randomUUID()]).expect(409);
			as("mentor", scope);
			await download(ids).expect(403);
			as("admin");
			expect(new Set(evidence.rows.map((row) => row.id)).size).toBe(11);
			await db.query("update cohort_tracks set capacity=13 where id=$1", [
				scope,
			]);
			await db.query(
				"insert into role_grants(scope_id,user_id,role) select $1,unnest($2::uuid[]),'learner'",
				[program, excluded],
			);
			as("lead");
			const pair = (await preview(explicit, undefined, false).expect(200)).body;
			expect(pair.available).toBe(1);
			await commit(explicit, pair.revision).expect(409);
			const one = { ...explicit, include: [excluded[0]] };
			const single = (await preview(one, undefined, false).expect(200)).body;
			await commit(one, single.revision).expect(200, { count: 1 });
			await commit(one, single.revision).expect(409);
		} finally {
			vi.restoreAllMocks();
			await app.close();
		}
	});
});
