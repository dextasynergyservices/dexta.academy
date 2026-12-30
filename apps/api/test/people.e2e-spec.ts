import { randomUUID } from "node:crypto";
import { connect } from "@dexta/pkg-db";
import { searchPeople } from "../src/modules/identity/people.js";
import type { Actor } from "../src/modules/identity/session.service.js";

const url = new URL(
	process.env.DATABASE_URL || "postgresql://localhost/unused",
);
const isolated =
	url.hostname === "127.0.0.1" &&
	url.pathname === "/dexta_test" &&
	!url.search &&
	process.env.NODE_ENV === "test";

describe.runIf(isolated)("Account selection", () => {
	it("paginates eligible accounts and searches the complete result set", async () => {
		const db = connect(url.href);
		const tx = await db.pool.connect();
		try {
			await tx.query("begin");
			const tag = randomUUID();
			await tx.query(
				`with accounts as (
   insert into "user"(name,email,email_verified,updated_at)
   select 'Élodie '||i, $1||'-'||i||'@example.invalid',i<>13,now() from generate_series(1,14) i returning id,email
 ) insert into profiles(user_id,timezone,policy_version,device_ready,disabled_at)
 select id,'Africa/Lagos','v1',true,case when email like '%-14@%' then now() end from accounts`,
				[tag],
			);
			const actor: Actor = {
				id: randomUUID(),
				email: "test@example.invalid",
				name: "Test",
				theme: null,
				timezone: "Africa/Lagos",
				locale: "en",
				sessionId: randomUUID(),
				verifiedMfa: true,
				enabledMfa: true,
				requiresMfa: false,
				staffAuthorized: true,
				grants: [
					{
						role: "admin",
						id: randomUUID(),
						scope: randomUUID(),
						label: "Academy",
					},
				],
			};
			const query = {
				q: tag.toUpperCase(),
				size: "10",
				unassigned: true,
			} as const;
			const first = await searchPeople(tx, actor, query);
			expect(first.rows).toHaveLength(10);
			expect(first.next).toBeTruthy();
			const last = await searchPeople(tx, actor, {
				...query,
				after: first.next ?? undefined,
			});
			expect(last.next).toBeNull();
			expect(last.rows).toHaveLength(2);
			const all = [...first.rows, ...last.rows];
			expect(new Set(all.map((row) => row.id)).size).toBe(12);
			expect(
				all.every((row) => row.unassigned && !/-1[34]@/.test(row.email)),
			).toBe(true);
			const match = last.rows[0];
			expect(
				(await searchPeople(tx, actor, { ...query, q: match.email })).rows,
			).toEqual([match]);
			expect(
				(
					await searchPeople(tx, actor, {
						...query,
						q: match.name.toLowerCase(),
						size: "50",
					})
				).rows,
			).toContainEqual(match);
			const scope = randomUUID();
			await tx.query(
				"insert into access_scopes(id,kind,label) values($1,'program','Test program')",
				[scope],
			);
			await tx.query(
				"insert into role_grants(scope_id,user_id,role) values($1,$2,'mentor')",
				[scope, match.id],
			);
			expect(
				(await searchPeople(tx, actor, { ...query, q: match.email })).rows,
			).toEqual([]);
			expect(
				(
					await searchPeople(tx, actor, {
						...query,
						q: match.email,
						unassigned: false,
					})
				).rows,
			).toEqual([{ ...match, unassigned: false }]);
			await expect(
				searchPeople(tx, { ...actor, staffAuthorized: false }, query),
			).rejects.toMatchObject({ status: 403 });
		} finally {
			await tx.query("rollback");
			tx.release();
			await db.pool.end();
		}
	});
});
