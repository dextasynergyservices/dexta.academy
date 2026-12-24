import * as c from "@dexta/pkg-contracts";
import {
	ConflictException,
	Inject,
	Injectable,
	NotFoundException,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import type { ListWindow } from "../../list-window.js";
import { TeamAccess } from "./access.js";
@Injectable()
export class TasksService {
	constructor(@Inject(TeamAccess) private readonly access: TeamAccess) {}
	space(
		req: Request,
		id: string,
		page: ListWindow & { taskAfter?: string } = {},
	) {
		return this.access.run(req, async (tx, user) => {
			const { team, viewer } = await this.access.access(tx, user, id);
			const brief = c.projectBrief.parse(
				(
					await tx.query("select body from project_versions where id=$1", [
						team.version,
					])
				).rows[0].body,
			);
			const milestones = (
				await tx.query(
					"select id,title from milestone_instances where team_id=$1 order by position",
					[id],
				)
			).rows;
			const tasks = (
				await tx.query(
					`select x.id,x.title,x.revision,x.owner_id as owner,u.name as "ownerName",x.status,x.blocker,x.resource,x.due_at,x.milestone_id as milestone from project_tasks x join enrollments e on e.id=x.owner_id join "user" u on u.id=e.user_id where x.team_id=$1 and ($2::uuid is null or (x.due_at,x.id)>(select due_at,id from project_tasks where team_id=$1 and id=$2)) order by x.due_at,x.id limit $3`,
					[id, page.taskAfter ?? null, page.take ? 50 : 200],
				)
			).rows;
			const events = (
				await tx.query(
					`select a.id,a.title,a.action,a.created_at,u.name as actor from team_activity a join "user" u on u.id=a.actor_id where team_id=$1 and ($2::uuid is null or (a.created_at,a.id)<(select created_at,id from team_activity where team_id=$1 and id=$2)) order by a.created_at desc,a.id desc limit $3`,
					[id, page.after ?? null, page.take ?? 30],
				)
			).rows;
			const peerTargets =
				viewer === "learner" && team.status === "open"
					? (
							await tx.query(
								"select e.id from enrollments e where e.id=any($1::uuid[]) and e.state='active' and e.user_id<>$2 and not exists(select 1 from peer_observations p join enrollments a on a.id=p.author where p.team_id=$3 and a.user_id=$2 and p.subject=e.id)",
								[team.members.map((x) => x.enrollment), user.id, id],
							)
						).rows.map((m) => m.id)
					: undefined;
			return c.teamSpace.parse({
				peerTargets,
				...team,
				viewer,
				scenario: brief.scenario,
				objectives: brief.objectives,
				criteria: brief.criteria,
				milestones,
				tasks: tasks.map(({ due_at, ...task }) => ({
					...task,
					due: due_at.toISOString(),
				})),
				events: events.map(({ created_at, ...e }) => ({
					...e,
					at: created_at.toISOString(),
				})),
			});
		});
	}
	create(req: Request, id: string, d: z.infer<typeof c.createTask>) {
		return this.access.run(req, async (tx, user) => {
			const { team, program } = await this.access.access(tx, user, id, true);
			if (team.status !== "open") throw new ConflictException();
			if (
				!team.members.some((m) => m.enrollment === d.owner && m.active) ||
				Date.parse(d.due) > Date.parse(team.closes)
			)
				throw new UnprocessableEntityException();
			if (
				d.milestone &&
				!(
					await tx.query(
						"select id from milestone_instances where id=$1 and team_id=$2",
						[d.milestone, id],
					)
				).rowCount
			)
				throw new UnprocessableEntityException();
			const result = await tx.query(
				`insert into project_tasks (id,team_id,title,owner_id,milestone_id,due_at,resource)
select $1,$2,$3,$4,$5,$6,$7 where $6::timestamptz>clock_timestamp() and (select count(*) from project_tasks where team_id=$2)<200 on conflict do nothing`,
				[d.id, id, d.title, d.owner, d.milestone, d.due, d.resource],
			);
			if (!result.rowCount) throw new ConflictException();
			await this.access.log(
				tx,
				req,
				user,
				program,
				id,
				"task",
				d.title,
				"Create team task",
				{ task: d.id, owner: d.owner },
			);
			return { id: d.id };
		});
	}
	change(req: Request, id: string, d: z.infer<typeof c.taskChange>) {
		return this.access.run(req, async (tx, user) => {
			const teamId = (
				await tx.query("select team_id from project_tasks where id=$1", [id])
			).rows[0]?.team_id;
			if (!teamId) throw new NotFoundException();
			const { team, program, viewer } = await this.access.access(
				tx,
				user,
				teamId,
				true,
			);
			const task = (
				await tx.query(
					"select title,status,revision from project_tasks where id=$1 for update",
					[id],
				)
			).rows[0];
			if (team.status !== "open" || task.revision !== d.revision)
				throw new ConflictException();
			if (
				!c.canTransition(task.status, d.status, viewer === "mentor") ||
				((task.status === "done" || d.status === "blocked") &&
					d.reason.length < 3)
			)
				throw new UnprocessableEntityException();
			const changed = await tx.query(
				"update project_tasks set status=$1,blocker=$2,revision=revision+1 where id=$3 and revision=$4 and clock_timestamp()<$5::timestamptz",
				[
					d.status,
					d.status === "blocked" ? d.reason : "",
					id,
					d.revision,
					team.closes,
				],
			);
			if (!changed.rowCount) throw new ConflictException();
			await this.access.log(
				tx,
				req,
				user,
				program,
				teamId,
				d.status,
				task.title,
				d.reason || "Update team task",
				{ task: id, from: task.status, to: d.status },
			);
			return { id };
		});
	}
}
