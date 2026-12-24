import * as c from "@dexta/pkg-contracts";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import type { ListWindow } from "../../list-window.js";
import { requestId } from "../../operation.js";
import { score } from "../../rubric-score.js";
import { grants, TeamAccess } from "./access.js";
@Injectable()
export class DefenceService {
	constructor(@Inject(TeamAccess) private readonly access: TeamAccess) {}
	run(
		req: Request,
		change?: { id: string; marks: c.Marks },
		page: ListWindow & { scope?: string } = {},
	) {
		return this.access.run(req, async (tx, user) => {
			const scopes = grants(user, "evaluator");
			if (!user.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const rows = (
				await tx.query(
					`select a.id,t.id as "teamId",pin.scope,a.submitted_at,p.id proposal,t.name team,h.program_id,person.name,v.body->>'title' title,p.evidence shared,a.evidence personal,r.body rubric,s.marks->'score' as "teamScore",g.marks->'individualScore' as "individualScore",g.marks->'defenceScore' as "defenceScore",g.marks->'capstone' capstone,pin.weight
 from private_contributions a join team_deliveries d on d.proposal_id=a.proposal_id
 join team_proposals p on p.id=d.proposal_id join teams t on t.id=d.team_id
 join team_releases rel on rel.id=t.release_id join cohorts h on h.id=rel.cohort_id
 join project_versions v on v.id=rel.version_id join rubric_versions r on r.id=(v.body->>'rubric')::uuid and r.published
 join lateral jsonb_to_recordset(d.snapshot->'policies') as pin(id uuid,scope uuid,weight int) on pin.id=a.enrollment_id
 join staff_assignments sa on sa.scope_id=pin.scope and sa.role='evaluator' and sa.user_id=$1
 join enrollments e on e.id=a.enrollment_id join "user" person on person.id=e.user_id
 left join shared_reviews s on s.proposal_id=p.id left join defence_reviews g on g.contribution_id=a.id
 where pin.scope=any($2::uuid[]) and ($3::uuid is null or a.id=$3) and not exists(select 1 from enrollments own join jsonb_to_recordset(d.snapshot->'policies') ownpin(id uuid) on ownpin.id=own.id where own.user_id=$1)
 and ($4::uuid is null or (coalesce(g.created_at,'-infinity'),a.submitted_at,a.id)>(select coalesce(g2.created_at,'-infinity'),a2.submitted_at,a2.id from private_contributions a2 left join defence_reviews g2 on g2.contribution_id=a2.id where a2.id=$4))
 and ($5::uuid is null or pin.scope=$5) order by g.created_at nulls first,a.submitted_at,a.id limit $6 `,
					[
						user.id,
						scopes,
						change?.id ?? null,
						page.after ?? null,
						page.scope ?? null,
						page.take ?? 100,
					],
				)
			).rows;
			const cases = c.defenceQueue.parse(
				rows.map(
					({ program_id: _, proposal: __, weight, submitted_at, ...item }) => ({
						submitted: submitted_at.toISOString(),
						...item,
						teamWeight: weight,
					}),
				),
			);
			if (!change) return cases;
			const item = cases[0];
			if (!item) throw new NotFoundException();
			const { marks, id } = change;
			const { weight, proposal, program_id } = rows[0];
			if (item.capstone !== null || !!marks.team !== (item.teamScore === null))
				throw new ConflictException();
			const calculate = (levels: number[]) =>
				score(item.rubric.criteria, levels);
			const teamScore = marks.team ? calculate(marks.team) : item.teamScore;
			if (teamScore === null) throw new ConflictException();
			if (
				marks.team &&
				!(
					await tx.query(
						"insert into shared_reviews(proposal_id,actor,marks) values($1,$2,$3) on conflict do nothing",
						[proposal, user.id, { levels: marks.team, score: teamScore }],
					)
				).rowCount
			)
				throw new ConflictException();
			const individualScore = calculate(marks.individual),
				defenceScore = calculate(marks.defence);
			const capstone =
				(weight * teamScore + (100 - weight) * individualScore) / 100;
			if (
				!(
					await tx.query(
						"insert into defence_reviews(contribution_id,actor,marks) values($1,$2,$3) on conflict do nothing",
						[
							id,
							user.id,
							{ ...marks, individualScore, defenceScore, capstone },
						],
					)
				).rowCount
			)
				throw new ConflictException();
			await record(
				tx,
				user.id,
				program_id,
				requestId(req),
				"defence.review",
				id,
				"Record rubric evaluation",
				{ proposal },
			);
			return { id };
		});
	}
}
