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
import { grants, TeamAccess } from "./access.js";
@Injectable()
export class Observations {
	constructor(@Inject(TeamAccess) private readonly access: TeamAccess) {}
	send(req: Request, id: string, d: ReturnType<typeof c.observePeer.parse>) {
		return this.access.run(req, async (tx, user) => {
			const { team, viewer, program } = await this.access.access(
				tx,
				user,
				id,
				true,
			);
			if (viewer !== "learner") throw new ForbiddenException();
			if (team.status !== "open") throw new ConflictException();
			const member = team.members.find(
				(x) => x.enrollment === d.subject && x.active,
			);
			if (!member) throw new NotFoundException();
			const row = (
				await tx.query(
					`insert into peer_observations(team_id,author,subject,body)
select $1,e.id,$2,$3 from enrollments e join enrollments other on other.id=$2 and other.state='active' and other.user_id<>e.user_id
where e.user_id=$4 and e.id=any($5::uuid[]) and e.scope_id=any($6::uuid[]) and e.state='active' and clock_timestamp()<$7::timestamptz on conflict do nothing returning id`,
					[
						id,
						d.subject,
						d.body,
						user.id,
						team.members.map((x) => x.enrollment),
						grants(user, "learner"),
						team.closes,
					],
				)
			).rows[0];
			if (!row) throw new ConflictException();
			await record(
				tx,
				user.id,
				program,
				requestId(req),
				"peer.submitted",
				row.id,
				"Confidential observation",
				{},
			);
			return { id: row.id };
		});
	}
	review(
		req: Request,
		id: string,
		d?: ReturnType<typeof c.verifyPeer.parse>,
		page: ListWindow = {},
	) {
		return this.access.run(req, async (tx, user) => {
			const { viewer, program } = await this.access.access(tx, user, id, !!d);
			if (viewer !== "mentor") throw new ForbiddenException();
			if (!d)
				return c.peerQueue.parse(
					(
						await tx.query(
							"select id,subject,body,decision from peer_observations where team_id=$1 and ($2::uuid is null or (decision is not null,created_at,id)>(select decision is not null,created_at,id from peer_observations where team_id=$1 and id=$2)) order by (decision is not null),created_at,id limit $3",
							[id, page.after ?? null, page.take ?? 100],
						)
					).rows,
				);
			const row = await tx.query(
				"update peer_observations set moderator=$1,decision=$2,reason=$3,decided_at=now() where id=$4 and team_id=$5 and decision is null",
				[user.id, d.decision, d.reason, d.id, id],
			);
			if (!row.rowCount) throw new ConflictException();
			await record(
				tx,
				user.id,
				program,
				requestId(req),
				`peer.${d.decision}`,
				d.id,
				"Mentor reviewed observation",
				{ decision: d.decision },
			);
			return { id: d.id };
		});
	}
}
