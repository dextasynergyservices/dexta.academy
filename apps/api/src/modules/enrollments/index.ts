export { detectLocalSupport } from "./reporting.js";
import { ConflictException } from "@nestjs/common";
import type { Transaction } from "@dexta/pkg-db";
import { record } from "../../database.js";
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
	const {
		rows: [room],
	} = await tx.query(
		`select count(*)::int as total,count(*) filter(where scope_id=$2)::int as filled from enrollments where cohort_id=$1 and state in ('active','suspended','completed')`,
		[row.id, scope],
	);
	if (room.total >= row.capacity || room.filled >= row.seats)
		throw new ConflictException();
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
