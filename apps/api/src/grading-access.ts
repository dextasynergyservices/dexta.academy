import type { Transaction } from "@dexta/pkg-db";
import { ForbiddenException } from "@nestjs/common";
export async function requireGrading(
	tx: Transaction,
	user: string,
	track: string,
) {
	const result = await tx.query(
		"select 1 from grading_assignments a join role_grants g on g.id=a.grant_id join tracks t on t.id=a.track_id and t.program_id=g.scope_id where a.track_id=$1 and g.user_id=$2 and a.enabled and g.role='lead' and g.revoked_at is null and g.suspended_at is null for share of a,g",
		[track, user],
	);
	if (!result.rowCount) throw new ForbiddenException();
}
