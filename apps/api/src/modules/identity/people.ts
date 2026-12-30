import { peoplePage, type peopleQuery } from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import { ForbiddenException } from "@nestjs/common";
import type { z } from "zod";
import { type Actor, AuthorizationService } from "./session.service.js";

export async function peopleAccess(
	tx: Transaction,
	actor: Actor,
	query: Pick<z.infer<typeof peopleQuery>, "scope" | "unassigned">,
	lock = false,
) {
	const admin = AuthorizationService.permits(actor, "", "manage");
	const leads = actor.grants
		.filter((g) => g.role === "lead")
		.map((g) => g.scope);
	if (
		!actor.staffAuthorized ||
		(!admin && (!query.scope || !leads.length || query.unassigned))
	)
		throw new ForbiddenException();
	let cohort: string | null = null;
	let seats = 0;
	let capacity = 0;
	if (query.scope) {
		const {
			rows: [target],
		} = await tx.query(
			`select c.id,c.capacity,o.capacity as seats from cohort_tracks o join cohorts c on c.id=o.cohort_id
			join access_scopes s on s.id=o.id and s.active
			where o.id=$1 and c.state in ('scheduled','active')
			and ($2 or c.program_id=any($3::uuid[]) or o.id=any($3::uuid[])) ${lock ? "for update of c,o for share of s" : ""}`,
			[query.scope, admin, leads],
		);
		if (!target) throw new ForbiddenException();
		cohort = target.id;
		seats = target.seats;
		capacity = target.capacity;
	}
	return { admin, leads, cohort, seats, capacity };
}
// Suspended grants still count as assignments. The four bindings are shared with bulk review.
export const eligiblePeople = `select u.id,u.name,u.email, ($1::boolean and not exists (
				select 1 from role_grants g join access_scopes s on s.id=g.scope_id and s.active
				where g.user_id=u.id and g.revoked_at is null
			)) as unassigned
			from "user" u join profiles p on p.user_id=u.id
			where u.email_verified and p.disabled_at is null and u.id<>$2
			and ($3::uuid is null or not exists (
				select 1 from enrollments e where e.user_id=u.id and e.cohort_id=$3
				and e.state in ('active','suspended','completed')
			))
			and ($1 or exists (
				select 1 from role_grants g join access_scopes s on s.id=g.scope_id and s.active
				where g.user_id=u.id and g.role='learner' and g.scope_id=any($4::uuid[])
				and g.revoked_at is null and g.suspended_at is null
			))`;
export async function searchPeople(
	tx: Transaction,
	actor: Actor,
	query: z.infer<typeof peopleQuery>,
) {
	const { admin, leads, cohort } = await peopleAccess(tx, actor, query);
	const size = Number(query.size);
	const { rows } = await tx.query(
		`with eligible as (${eligiblePeople}) select * from eligible where ($5::uuid is null or id>$5) and (strpos(lower(name),lower($6))>0 or strpos(lower(email),lower($6))>0) and (not $7::boolean or unassigned) order by id limit $8`,
		[
			admin,
			actor.id,
			cohort,
			leads,
			query.after ?? null,
			query.q,
			query.unassigned,
			size + 1,
		],
	);
	return peoplePage.parse({
		rows: rows.slice(0, size),
		next: rows.length > size ? rows[size - 1].id : null,
	});
}
