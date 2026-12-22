import { ConflictException } from "@nestjs/common";
import type { Transaction } from "@dexta/pkg-db";
import { transferPreview } from "@dexta/pkg-contracts";
import { flatten, outstandingChecks } from "../releases/index.js";

// Called with the cohort locked and both offerings authorized.
export async function creditOptions(
	tx: Transaction,
	id: string,
	destination: string,
) {
	const {
		rows: [pin],
	} = await tx.query(
		`select h.state,s.curriculum_id as source,d.curriculum_id as target,a.body as original,b.body as next
from enrollments e join cohorts h on h.id=e.cohort_id join cohort_tracks s on s.id=e.scope_id
join cohort_tracks d on d.cohort_id=h.id and d.id<>s.id
left join content_manifests a on a.id=s.curriculum_id left join content_manifests b on b.id=d.curriculum_id
where e.id=$1 and d.id=$2 and e.state='active'`,
		[id, destination],
	);
	if (!pin) throw new ConflictException();
	if (pin.state === "scheduled")
		return transferPreview.parse({
			source: null,
			target: null,
			required: false,
			completed: [],
			lessons: [],
		});
	if (!pin.original || !pin.next) throw new ConflictException();
	const { rows } = await tx.query(
		`select lesson_id, resource_id, 'resource' as kind from resource_progress where enrollment_id=$1 and version_id=$2 and confirmed_at is not null
union all select lesson_id,null,'practice' from lesson_reflections where enrollment_id=$1 and version_id=$2 and length(trim(reflection))>0
union all select lesson_id,null,'credit' from lesson_credits where enrollment_id=$1 and version_id=$2`,
		[id, pin.source],
	);
	const { rows: checks } = await tx.query(
		`select lesson_id from (${outstandingChecks}) checks where enrollment_id=$1 and version_id=$2`,
		[id, pin.source],
	);
	const completed = flatten(pin.original).filter((l) => {
		if (checks.some((c) => c.lesson_id === l.id)) return false;
		const evidence = rows.filter((r) => r.lesson_id === l.id);
		return (
			evidence.some((r) => r.kind === "credit") ||
			(evidence.some((r) => r.kind === "practice") &&
				l.resources.every(
					(item) =>
						!item.required || evidence.some((r) => r.resource_id === item.id),
				))
		);
	});
	const ref = ({
		id,
		title,
		objectives,
	}: ReturnType<typeof flatten>[number]) => ({ id, title, objectives });
	return transferPreview.parse({
		source: pin.source,
		target: pin.target,
		required: true,
		completed: completed.map(ref),
		lessons: flatten(pin.next).map(ref),
	});
}
