import type { Transaction } from "@dexta/pkg-db";
import { ConflictException } from "@nestjs/common";
import { record } from "../../database.js";
import { EnrollmentConflict } from "../../errors.js";

export { detectLocalSupport } from "./reporting.js";
// Seat reservations hold the cohort lock until the grants and audit rows commit.
export async function remainingSeats(
	tx: Transaction,
	cohort: string,
	scope: string,
	capacity: number,
	seats: number,
) {
	const {
		rows: [room],
	} = await tx.query(
		`select count(*)::int as total,count(*) filter(where scope_id=$2)::int as filled from enrollments where cohort_id=$1 and state in ('active','suspended','completed')`,
		[cohort, scope],
	);
	return {
		available: Math.max(
			0,
			Math.min(capacity - room.total, seats - room.filled),
		),
		limit:
			room.total >= capacity
				? ("cohortFull" as const)
				: room.filled >= seats
					? ("trackFull" as const)
					: ("insufficientSeats" as const),
	};
}
export async function enrollSelected(
	tx: Transaction,
	cohort: string,
	scope: string,
	users: string[],
	actor: string,
	request: string,
	reason: string,
) {
	const {
		rows: [result],
	} = await tx.query(
		`with accounts as (
		select u.id from "user" u join profiles p on p.user_id=u.id
		where u.id=any($1::uuid[]) and u.email_verified and p.disabled_at is null and u.id<>$4
		order by u.id for share of u,p
	), added as (
		insert into enrollments(cohort_id,scope_id,user_id)
		select $2,$3,id from accounts on conflict do nothing returning id,user_id
	), granted as (
		insert into role_grants(user_id,scope_id,role)
		select user_id,$3,'learner' from added on conflict do nothing returning user_id
	), logged as (
		insert into audit_events(actor_id,scope_id,request_id,action,target_id,reason,changes)
		select $4,$3,$5,'enroll',a.id,$6,jsonb_build_object('state','active','user',a.user_id)
		from added a join granted g on g.user_id=a.user_id returning id
	) select count(*)::int as count from logged`,
		[users, cohort, scope, actor, request, reason],
	);
	if (result.count !== users.length) throw new ConflictException();
	return { count: users.length };
}

// The cohort row serializes reservations across all offerings, including transfers.
export async function reserveEnrollment(
	tx: Transaction,
	scope: string,
	user: string,
	actor: string,
	request: string,
	reason: string,
	legacy = false,
) {
	const {
		rows: [row],
	} = await tx.query(
		`select c.id,c.capacity,c.state,o.capacity as seats from cohort_tracks o join cohorts c on c.id=o.cohort_id where o.id=$1 for update of c`,
		[scope],
	);
	if (!row && legacy) return;
	if (!row || !["scheduled", "active"].includes(row.state))
		throw new ConflictException();
	const room = await remainingSeats(tx, row.id, scope, row.capacity, row.seats);
	if (!room.available) {
		if (legacy) throw new ConflictException();
		throw new EnrollmentConflict(room.limit);
	}
	const {
		rows: [item],
	} = await tx.query(
		`insert into enrollments(cohort_id,scope_id,user_id) select $1,$2,p.user_id from profiles p where p.user_id=$3 and p.disabled_at is null on conflict do nothing returning id`,
		[row.id, scope, user],
	);
	if (!item) throw new ConflictException();
	await record(tx, actor, scope, request, "enroll", item.id, reason, {
		state: "active",
	});
	return item.id as string;
}
export async function syncEnrollment(
	tx: Transaction,
	user: string,
	scope: string,
	state: "suspended" | "withdrawn",
) {
	await tx.query(
		"update enrollments set state=$3,revision=revision+1 where user_id=$1 and scope_id=$2 and state in ('active','suspended')",
		[user, scope, state],
	);
}
