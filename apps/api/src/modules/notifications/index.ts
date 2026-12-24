import { EventEmitter } from "node:events";
import { afterCommit, type Transaction } from "@dexta/pkg-db";
export const signals = new EventEmitter();
function wake() {
	signals.emit("pending");
}

// Reuse the same policy when inserting, listing, opening and dispatching.
export const eligible = `exists(select 1 from cohort_tracks o join cohorts h on h.id=o.cohort_id
join role_grants g on g.user_id=n.recipient and g.role::text=n.role and g.scope_id in(o.id,h.program_id)
join access_scopes a on a.id=g.scope_id and a.active
join profiles p on p.user_id=g.user_id and p.disabled_at is null
where o.id=n.scope_id and h.state='active' and g.suspended_at is null and g.revoked_at is null
and ((n.role='learner' and g.scope_id=o.id and exists(select 1 from enrollments e where e.scope_id=o.id and e.user_id=n.recipient and e.state='active'))
or (n.role='mentor' and exists(select 1 from staff_assignments sa where sa.user_id=n.recipient and sa.scope_id=o.id and sa.role='mentor'))
or (n.role='lead' and g.scope_id=h.program_id))
and (n.room is null or (
case split_part(n.room,':',1)
when 'team' then exists(select 1 from teams t where t.id=split_part(n.room,':',2)::uuid and ((n.role='mentor' and t.mentor_id=n.recipient) or (n.role='learner' and exists(select 1 from team_members m join enrollments e on e.id=m.enrollment_id where m.team_id=t.id and m.ended_at is null and e.user_id=n.recipient and e.scope_id=o.id and e.state='active'))))
when 'dm' then not exists(select 1 from direct_blocks b where b.channel_id=n.room and b.blocked)
and exists(select 1 from enrollments e join staff_assignments sa on sa.scope_id=e.scope_id and sa.role='mentor' and sa.user_id=split_part(n.room,':',3)::uuid join role_grants mg on mg.user_id=sa.user_id and mg.role='mentor' and mg.scope_id in(o.id,h.program_id) and mg.revoked_at is null and mg.suspended_at is null join role_grants lg on lg.user_id=e.user_id and lg.role='learner' and lg.scope_id=o.id and lg.revoked_at is null and lg.suspended_at is null where e.id=split_part(n.room,':',2)::uuid and e.scope_id=o.id and e.state='active' and n.recipient in(e.user_id,sa.user_id))
when 'track' then o.id::text=split_part(n.room,':',2)
when 'cohort' then h.id::text=split_part(n.room,':',2)
else o.id::text=split_part(n.room,':',2) and o.curriculum_id::text=split_part(n.room,':',3) end)))
and (n.source is null or (not exists(select 1 from moderation_reports r where (r.post_id=n.source or r.message_id=n.source) and r.status<>'dismiss') and not exists(select 1 from discussion_posts p where p.id=n.source and p.deleted)))`;

async function publish(tx: Transaction, query: string, args: unknown[]) {
	const result = await tx.query(
		`with candidates as (${query})
insert into notifications(recipient,scope_id,role,kind,event_key,room,source)
select distinct on(n.recipient,n.event_key) n.recipient,n.scope_id,n.role,n.kind,n.event_key,n.room,n.source
from candidates n left join notification_preferences f on f.recipient=n.recipient
where ${eligible} and coalesce(case n.kind when 'team' then f.team when 'mention' then f.mention when 'reply' then f.reply end,true)
and not exists(select 1 from chat_markers m where m.channel_id=n.room and m.user_id=n.recipient and m.muted and n.kind in ('mention','reply'))
order by n.recipient,n.event_key,n.role,n.scope_id on conflict(recipient,event_key) do nothing`,
		args,
	);
	if (result.rowCount) afterCommit(tx, wake);
}
export function scheduleEvent(
	tx: Transaction,
	kind: "release" | "due" | "workshop",
	key: string,
	scope: string,
	enrollment?: string | null,
	override?: { release: string; revision: number },
) {
	return publish(
		tx,
		`select e.user_id recipient,e.scope_id,'learner' role,$1::text kind,$2::text event_key,null::text room,null::uuid source from enrollments e where e.state='active' and e.scope_id=$3 and ($4::uuid is null or e.id=$4) and ($5::uuid is null or exists(select 1 from activity_overrides a where a.release_id=$5 and a.revision=$6 and a.enrollment_id=e.id))`,
		[
			kind,
			`v1:${kind}:${key}`,
			scope,
			enrollment ?? null,
			override?.release ?? null,
			override?.revision ?? null,
		],
	);
}
export function projectFeedback(tx: Transaction, id: string, final = false) {
	return publish(
		tx,
		`select e.user_id recipient,e.scope_id,'learner' role,case when $2::boolean then 'result' else 'feedback' end kind,'v1:project:'||s.id event_key,null::text room,null::uuid source from project_submissions s join project_assignments a on a.id=s.assignment_id join enrollments e on e.id=a.enrollment_id where s.id=$1`,
		[id, final],
	);
}
export function graduationEvent(tx: Transaction, id: string) {
	return publish(
		tx,
		`select e.user_id recipient,e.scope_id,'learner' role,'result' kind,'v1:graduation:'||d.id event_key,null::text room,null::uuid source from graduation_decisions d join enrollments e on e.id=d.enrollment_id where d.id=$1`,
		[id],
	);
}
export function publishedResult(tx: Transaction, id: string) {
	return publish(
		tx,
		`select e.user_id recipient,e.scope_id,'learner' role,k.kind,'v1:'||k.kind||':'||r.id event_key,null::text room,null::uuid source from assessment_results r join assessment_attempts a on a.id=r.attempt_id join enrollments e on e.id=a.enrollment_id cross join (values('result'),('feedback')) k(kind) where r.id=$1 and (k.kind='result' or length(trim(r.feedback))>0)`,
		[id],
	);
}
export function teamChanged(tx: Transaction, id: string, defence = false) {
	return publish(
		tx,
		`select v.recipient,e.scope_id,v.role,'team' kind,case when $2::boolean then 'v1:defence:'||t.id||':'||t.defence_revision else 'v1:team:'||t.id||':'||t.revision end event_key,'team:'||t.id room,null::uuid source from teams t join team_members m on m.team_id=t.id and m.ended_at is null join enrollments e on e.id=m.enrollment_id cross join lateral (values(e.user_id,'learner'),(t.mentor_id,'mentor')) v(recipient,role) where t.id=$1`,
		[id, defence],
	);
}
export async function conversationEvent(
	tx: Transaction,
	room: string,
	source: string,
	actor: string,
	body: string,
	reply: string | null,
) {
	if (!reply && !body.includes("@")) return;
	// Resolve chat recipients inside the authorized room, including people who haven't posted.
	const [kind, resource] = room.split(":");
	if (["track", "team", "cohort"].includes(kind) && body.includes("@")) {
		const broadcast = /(?:^|\s)@(?:everyone|all)(?=$|[\s.,!?;:])/iu.test(body);
		const scope =
			kind === "track"
				? "o.id=$3"
				: kind === "cohort"
					? "h.id=$3"
					: "h.id=(select tr.cohort_id from teams tm join team_releases tr on tr.id=tm.release_id where tm.id=$3)";
		return publish(
			tx,
			`with audience as (
select distinct g.user_id recipient,o.id scope_id,g.role::text role,$1::text room,$2::uuid source
from cohort_tracks o join cohorts h on h.id=o.cohort_id join role_grants g on g.scope_id in(o.id,h.program_id)
where ${scope} and g.user_id<>$4 and g.role in ('learner','mentor','lead')
), matched as (
select n.*,lower(u.name) display_name,exists(select 1 from chat_messages m where m.channel_id=$1 and m.id=$5 and m.author_id=n.recipient) replied
from audience n join "user" u on u.id=n.recipient where ${eligible}
), unique_names as (select display_name from matched group by display_name having count(distinct recipient)=1)
select recipient,scope_id,role,case when replied then 'reply' else 'mention' end kind,'v1:conversation:'||$1||':'||$2::uuid event_key,room,source
from matched where replied or $6::boolean or (display_name in (select display_name from unique_names)
and display_name not in ('all','everyone','') and exists(select 1 from regexp_split_to_table(lower(' '||$7::text),'[[:space:]]@') with ordinality as part(word,idx)
where idx>1 and starts_with(word,display_name) and substring(word from length(display_name)+1 for 1) !~ '[[:alnum:]_-]'))`,
			[room, source, resource, actor, reply, broadcast, body],
		);
	}
	// Private messages and discussions retain prior-speaker resolution.
	const posts = room.startsWith("lesson:") || room.startsWith("course:");
	const from = posts
		? "discussion_posts p join discussion_threads t on t.id=p.thread_id where t.channel_id=$1 and not p.deleted"
		: "chat_messages p where p.channel_id=$1";
	const { rows } = await tx.query(
		`select u.id,u.name,bool_or(p.id=$2) as replied from (select p.author_id,p.id from ${from}) p join "user" u on u.id=p.author_id where u.id<>$3 and (p.id=$2 or strpos(lower($4),'@'||lower(u.name))>0) group by u.id order by replied desc,u.id limit 51`,
		[room, reply, actor, body],
	);
	const names = rows.filter(
		(x) => x.name && body.toLowerCase().includes(`@${x.name.toLowerCase()}`),
	);
	const targets = rows.filter(
		(x) =>
			x.replied ||
			(rows.length <= 50 &&
				names.filter((y) => y.name.toLowerCase() === x.name.toLowerCase())
					.length === 1 &&
				body
					.toLowerCase()
					.split(`@${x.name.toLowerCase()}`)
					.slice(1)
					.some((tail: string) => !/^\p{L}|^\p{N}/u.test(tail))),
	);
	if (!targets.length) return;
	await publish(
		tx,
		`select r.id recipient,o.id scope_id,g.role::text role,case when r.replied then 'reply' else 'mention' end kind,'v1:conversation:'||$1||':'||$2::uuid event_key,$1::text room,$2::uuid source from jsonb_to_recordset($3::jsonb) r(id uuid,replied boolean) join role_grants g on g.user_id=r.id join cohorts h on true join cohort_tracks o on o.cohort_id=h.id and g.scope_id in(h.program_id,o.id) where g.role in ('learner','mentor','lead') and (split_part($1,':',1)<>'team' or exists(select 1 from teams t join team_releases tr on tr.id=t.release_id where t.id=split_part($1,':',2)::uuid and tr.cohort_id=h.id))`,
		[
			room,
			source,
			JSON.stringify(targets.map((x) => ({ id: x.id, replied: x.replied }))),
		],
	);
}
