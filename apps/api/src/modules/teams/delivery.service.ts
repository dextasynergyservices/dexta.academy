import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import { requestId } from "../../operation.js";
import { grants, TeamAccess } from "./access.js";

@Injectable()
export class DeliveryService {
	constructor(@Inject(TeamAccess) private readonly access: TeamAccess) {}
	run(req: Request, id: string, d?: c.DeliveryAction) {
		return this.access.run(req, async (tx, user) => {
			const { team, viewer, program } = await this.access.access(
				tx,
				user,
				id,
				!!d,
			);
			const me =
				viewer === "learner"
					? (
							await tx.query(
								"select id from enrollments where user_id=$1 and id=any($2::uuid[]) and scope_id=any($3::uuid[]) and state='active' for share",
								[
									user.id,
									team.members.map((x) => x.enrollment),
									grants(user, "learner"),
								],
							)
						).rows[0]?.id
					: null;
			if (viewer === "learner" && !me) throw new ForbiddenException();
			const receipt = (
				await tx.query(
					"select proposal_id,snapshot,submitted_at from team_deliveries where team_id=$1",
					[id],
				)
			).rows[0];
			const members = receipt
				? c.teamSummary.shape.members.parse(receipt.snapshot.members)
				: team.members;
			if (receipt && me && !members.some((x) => x.enrollment === me))
				throw new ForbiddenException();
			const proposals = (
				await tx.query(
					`select distinct on (p.lead) p.id,p.lead,p.evidence,
 array(select enrollment_id from team_confirmations where proposal_id=p.id) confirmed,
 array(select enrollment_id from team_confirmations where proposal_id=p.id and exception is not null) exceptions
 from team_proposals p where p.team_id=$1 and (case when $2::uuid is null then p.revision=$3 else p.id=$2 end) order by p.lead,p.created_at desc,p.id`,
					[id, receipt?.proposal_id ?? null, team.revision],
				)
			).rows;
			if (!d) {
				const own =
					receipt && me
						? (
								await tx.query(
									"select evidence from private_contributions where proposal_id=$1 and enrollment_id=$2",
									[receipt.proposal_id, me],
								)
							).rows[0]
						: null;
				return c.deliveryState.parse({
					me,
					members,
					proposals,
					submitted: receipt?.submitted_at.toISOString() ?? null,
					canWrite:
						team.status === "open" &&
						(!!receipt ||
							(members.every((m) => m.active) &&
								!!(
									await tx.query(
										"select 1 where clock_timestamp()<$1::timestamptz",
										[team.due],
									)
								).rowCount)),
					private: own?.evidence ?? null,
				});
			}
			if ((d.action === "except") !== (viewer === "mentor"))
				throw new ForbiddenException();
			if (team.status !== "open" || !!receipt !== (d.action === "contribute"))
				throw new ConflictException();
			const proposal = d.action === "propose" ? d.id : d.proposal;
			const selected = proposals.find((x) => x.id === proposal);
			if (d.action !== "propose" && !selected) throw new ConflictException();
			if (d.action !== "contribute" && members.some((x) => !x.active))
				throw new ConflictException();
			const deadline = d.action === "contribute" ? team.closes : team.due;
			if (
				!(
					await tx.query("select 1 where clock_timestamp()<$1::timestamptz", [
						deadline,
					])
				).rowCount
			)
				throw new ConflictException();
			switch (d.action) {
				case "propose":
					if (team.revision !== d.revision) throw new ConflictException();
					await insert(
						tx,
						"insert into team_proposals(id,team_id,revision,lead,evidence) values($1,$2,$3,$4,$5)",
						[d.id, id, d.revision, me, d.evidence],
					);
					await insert(
						tx,
						"insert into team_confirmations(proposal_id,enrollment_id,actor) values($1,$2,$3)",
						[d.id, me, user.id],
					);
					break;
				case "except":
				case "confirm": {
					const member = d.action === "except" ? d.member : me;
					if (!members.some((x) => x.enrollment === member))
						throw new ForbiddenException();
					await insert(
						tx,
						"insert into team_confirmations(proposal_id,enrollment_id,actor,exception) values($1,$2,$3,$4)",
						[
							proposal,
							member,
							user.id,
							d.action === "except" ? d.reason : null,
						],
					);
					break;
				}
				case "deliver": {
					if (selected?.lead !== me) throw new ForbiddenException();
					if (!members.every((x) => selected.confirmed.includes(x.enrollment)))
						throw new ConflictException();
					const pins = (
						await tx.query(
							`select e.id,o.id as scope,o.policy_id as policy,m.body from enrollments e join cohort_tracks o on o.id=e.scope_id join content_manifests m on m.id=o.policy_id where e.id=any($1::uuid[]) and e.state='active' for share of e,o`,
							[members.map((x) => x.enrollment)],
						)
					).rows;
					if (pins.length !== members.length) throw new ConflictException();
					const policies = pins.map((p) => ({
						id: p.id,
						scope: p.scope,
						policy: p.policy,
						weight: c.policy.parse(p.body).teamPercent,
					}));
					await insert(
						tx,
						"insert into team_deliveries(proposal_id,team_id,snapshot) values($1,$2,$3)",
						[proposal, id, { members, policies, version: team.version }],
					);
					break;
				}
				case "contribute":
					await insert(
						tx,
						"insert into private_contributions(id,proposal_id,enrollment_id,evidence) values($1,$2,$3,$4)",
						[d.id, proposal, me, d.evidence],
					);
					break;
			}
			await record(
				tx,
				user.id,
				program,
				requestId(req),
				`delivery.${d.action}`,
				id,
				d.action === "except" ? d.reason : d.action,
				{ proposal, member: d.action === "except" ? d.member : me },
			);
			return { id: proposal };
		});
	}
}
async function insert(tx: Transaction, sql: string, args: unknown[]) {
	if (!(await tx.query(`${sql} on conflict do nothing`, args)).rowCount)
		throw new ConflictException();
}
