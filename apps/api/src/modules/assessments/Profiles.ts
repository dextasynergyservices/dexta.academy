import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import {
	hosted,
	localOperations,
	reportUsers,
} from "../../local-operations.js";
import { requestId } from "../../operation.js";
import { Attempts } from "./Attempts.js";
import { Authoring } from "./Authoring.js";
import { finalGrade, readiness } from "./grades.js";

export const latestResults = `select distinct on(x.enrollment_id,x.assessment_id) x.enrollment_id,x.assessment_id,p.id,p.quarters,p.possible,x.sequence,a.body
 from assessment_results p join assessment_attempts x on x.id=p.attempt_id join assessment_versions a on a.id=x.assessment_id join activity_releases r on r.id=a.id
 left join lateral(select g.closes_at from activity_overrides g where g.release_id=r.id and g.enrollment_id=x.enrollment_id and g.revision>r.closed_revision and g.team_member_id is null order by g.revision desc limit 1)o on true
 where a.scope_id=$1 and a.version_id=$2 and a.published and r.published
 and (a.body->>'visibility'='on-review' or (r.manual_close and o.closes_at is null) or coalesce(o.closes_at,r.closes_at)<=now()) order by x.enrollment_id,x.assessment_id,x.sequence desc,p.revision desc`;
const shared = [
	"Critical thinking",
	"Problem solving",
	"AI literacy",
	"Collaboration",
];
const skills = (body: unknown) => [
	...new Set(c.assessmentBody.parse(body).questions.map((q) => q.skill)),
];
@Injectable()
export class Profiles {
	constructor(
		@Inject(Authoring) readonly auth: Authoring,
		@Inject(Attempts) readonly learner: Attempts,
	) {}
	async profiles(
		tx: Transaction,
		scope: string,
		version: string,
		grades: boolean,
		id?: string,
	) {
		const args = [scope, version];
		const people = (
			await tx.query(
				`select e.id,u.name,m.body as policy,o.policy_id,coalesce(att.total,0) as attendance
from enrollments e join "user" u on u.id=e.user_id join cohort_tracks o on o.id=e.scope_id join content_manifests m on m.id=o.policy_id
left join (select a.enrollment_id,count(*)::int as total from workshop_attendance a join workshops w on w.id=a.workshop_id
join workshop_tracks t on t.workshop_id=w.id where t.scope_id=$1 and not w.cancelled and w.starts_at<=now()
and a.status in ('present','equivalent') and a.confirmed_by is not null group by a.enrollment_id) att on att.enrollment_id=e.id
where e.scope_id=$1 and o.curriculum_id=$2 and e.state='active' and ($3::uuid is null or e.id=$3) order by u.name,e.id`,
				[...args, id ?? null],
			)
		).rows;
		const tests = (
			await tx.query(
				"select id,body from assessment_versions where scope_id=$1 and version_id=$2 and published",
				args,
			)
		).rows;
		const results = (
			await tx.query(
				`select * from (${latestResults}) r where ($3::uuid is null or enrollment_id=$3)`,
				[...args, id ?? null],
			)
		).rows;
		const snapshots = grades
			? (
					await tx.query(
						`select g.id,g.enrollment_id,g.created_at,g.breakdown from grade_snapshots g join enrollments e on e.id=g.enrollment_id
 where e.scope_id=$1 and g.version_id=$2 and ($3::uuid is null or g.enrollment_id=$3)
 and not exists(select 1 from jsonb_array_elements_text(g.sources||jsonb_build_array(g.breakdown->'result')) sid
 join assessment_results p on p.id=sid::uuid join assessment_attempts x on x.id=p.attempt_id join assessment_versions a on a.id=x.assessment_id join activity_releases r on r.id=a.id
 left join lateral(select closes_at from activity_overrides where release_id=r.id and enrollment_id=e.id and revision>r.closed_revision order by revision desc limit 1)o on true
 where a.body->>'visibility'='after-close' and (not r.manual_close or o.closes_at is not null) and coalesce(o.closes_at,r.closes_at)>now()) order by g.created_at desc`,
						[scope, version, id ?? null],
					)
				).rows
			: [];
		const rows = (
			await tx.query(
				`select v.enrollment_id,v.result_id as result,v.skill,v.level,v.notes,v.next_action as next,v.revision,v.created_at,u.name as reviewer from skill_verifications v join "user" u on u.id=v.reviewer join assessment_results p on p.id=v.result_id join assessment_attempts x on x.id=p.attempt_id join assessment_versions a on a.id=x.assessment_id where a.scope_id=$1 and a.version_id=$2 and ($3::uuid is null or v.enrollment_id=$3) order by v.created_at desc,v.revision desc`,
				[...args, id ?? null],
			)
		).rows;
		const required = [
			...new Set([...shared, ...tests.flatMap((x) => skills(x.body))]),
		];
		return c.matrix.parse(
			people.map((person) => {
				const approved = results.filter((x) => x.enrollment_id === person.id);
				const sources = approved.map((x) => ({
					id: x.id,
					title: x.body.title,
					baseline: x.body.kind === "entry",
					skills: skills(x.body),
				}));
				const history = rows
					.filter((x) => x.enrollment_id === person.id)
					.map(({ enrollment_id: _, created_at, ...h }) => ({
						...h,
						date: created_at.toISOString(),
					}));
				const policy = c.policy.parse(person.policy);
				const knowledge = approved.filter((x) => x.body.kind === "knowledge");
				const assessments =
					knowledge.length &&
					knowledge.length ===
						tests.filter((x) => x.body.kind === "knowledge").length
						? (25 * knowledge.reduce((n, x) => n + x.quarters, 0)) /
							knowledge.reduce((n, x) => n + x.possible, 0)
						: null;
				const overall = finalGrade(policy, {
					assessments: assessments ?? undefined,
				});
				const gates = readiness(
					policy,
					overall,
					required.map(
						(k) =>
							history.find(
								(v) => v.skill === k && sources.some((y) => y.id === v.result),
							)?.level ?? 0,
					),
					{ attendance: person.attendance },
				);
				return {
					id: person.id,
					name: person.name,
					snapshots: snapshots
						.filter((x) => x.enrollment_id === person.id)
						.map((x) => ({
							id: x.id,
							date: x.created_at.toISOString(),
							assessments: x.breakdown.assessments,
						})),
					skills: required,
					sources,
					history,
					policy: grades ? policy : null,
					grade: grades ? { assessments, overall, gates } : null,
				};
			}),
		);
	}
	myProfile(req: Request, id: string) {
		return this.learner.run(req, id, async (tx, _cards, p) => {
			const [profile] = await this.profiles(tx, p.scope, p.version, true, id);
			if (!profile) throw new NotFoundException();
			return profile;
		});
	}
	matrix(req: Request, id: string) {
		return this.auth.run(
			req,
			id,
			async (tx, s) => {
				const profiles = await this.profiles(tx, id, s.version, s.lead);
				if (!s.lead || (!localOperations() && !hosted("GRADUATION")))
					return profiles;
				const { rows } = await tx.query(
					`select distinct on(d.enrollment_id) d.enrollment_id,(d.snapshot->'grade'->>'overall')::float8 score from graduation_decisions d join enrollments e on e.id=d.enrollment_id join "user" u on u.id=e.user_id where e.scope_id=$1 and e.state='active' and ${reportUsers()} order by d.enrollment_id,d.revision desc`,
					[id],
				);
				const scores = new Map(rows.map((x) => [x.enrollment_id, x.score]));
				return c.matrix.parse(
					profiles.map((x) => ({
						...x,
						publishedOverall: scores.get(x.id) ?? null,
					})),
				);
			},
			true,
		);
	}
	verify(req: Request, id: string, d: ReturnType<typeof c.verifySkill.parse>) {
		return this.auth.run(
			req,
			d.scope,
			async (tx, s, actor) => {
				const [person] = await this.profiles(tx, s.scope, s.version, false, id);
				if (
					!person?.sources.some(
						(x) => x.id === d.result && x.skills.includes(d.skill),
					)
				)
					throw new ForbiddenException();
				const last = person.history.find((v) => v.skill === d.skill);
				if ((last?.revision ?? 0) !== d.revision || (last && !d.reason.trim()))
					throw new ConflictException();
				const r = await tx.query(
					`insert into skill_verifications(enrollment_id,result_id,skill,level,revision,reviewer,notes,next_action,reason) select $1,$2,$3,$4,$5,$6,$7,$8,$9 from enrollments where id=$1 and user_id<>$6 and state='active' on conflict do nothing returning id`,
					[
						id,
						d.result,
						d.skill,
						d.level,
						d.revision + 1,
						actor,
						d.notes,
						d.next,
						d.reason,
					],
				);
				if (!r.rowCount) throw new ConflictException();
				await record(
					tx,
					actor,
					d.scope,
					requestId(req),
					"skill.verify",
					r.rows[0].id,
					d.reason || "Evidence verified",
					{ revision: d.revision + 1 },
				);
				return { id: r.rows[0].id };
			},
			true,
		);
	}
}
