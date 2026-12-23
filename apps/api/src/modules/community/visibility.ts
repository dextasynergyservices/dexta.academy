import type { Transaction } from "@dexta/pkg-db";
export const postVisible =
	"not p.deleted and not exists(select 1 from moderation_reports mr where mr.post_id=p.id and mr.status<>'dismiss')";
export function visibleMessage(alias: "m" | "parent") {
	return `not exists(select 1 from moderation_reports mr where mr.message_id=${alias}.id and mr.status<>'dismiss')`;
}
export async function canWrite(tx: Transaction, room: string, user: string) {
	await tx.query("select pg_advisory_xact_lock(hashtextextended($1,1))", [
		room + user,
	]);
	return !(
		await tx.query(
			"select 1 from channel_restrictions where channel_id=$1 and user_id=$2 and restricted",
			[room, user],
		)
	).rowCount;
}
