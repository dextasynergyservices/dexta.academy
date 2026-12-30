import { contentMatches } from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";

// Search the immutable manifests, never drafts, evaluator notes or submissions.
export async function lookupPublished(
	tx: Transaction,
	q: string,
	admin: boolean,
	programs: string[],
) {
	const { rows } = await tx.query(
		`with permitted as (
 select id,name from programs where archived_at is null and ($1::boolean or id=any($2::uuid[]))
), matches as (
 select item.kind,(item.node->>'id')::uuid id,item.node->>'title' title,p.id program,
 concat_ws(' · ',p.name,t.name) context,t.id track,v.id version,v.version revision
 from permitted p join tracks t on t.program_id=p.id and t.archived_at is null
 join published_versions v on v.track_id=t.id and v.kind='curriculum' and v.retired_at is null
 join content_manifests m on m.id=v.id
 cross join lateral jsonb_array_elements(m.body::jsonb->'courses') as course(value)
 cross join lateral (
 select 'course' kind,course.value node
 union all
 select 'lesson',lesson.value from jsonb_array_elements(course.value->'modules') unit(value)
 cross join lateral jsonb_array_elements(unit.value->'lessons') lesson(value)
 ) item
 union all
 select 'project',v.id,v.body->>'title',p.id,p.name,null::uuid,v.id,v.version
 from permitted p join project_definitions d on d.program_id=p.id
 join project_versions v on v.definition_id=d.id and v.state='published'
)
select * from matches where strpos(lower(title),lower($3))>0
order by strpos(lower(title),lower($3)),lower(title),revision desc,version,id limit 11`,
		[admin, programs, q],
	);
	return contentMatches.parse({
		items: rows.slice(0, 10),
		more: rows.length > 10,
	});
}
