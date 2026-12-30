import * as c from "@dexta/pkg-contracts";
import {
	applyDecorators,
	Body,
	Controller,
	Get,
	Inject,
	Module,
	Param,
	ParseUUIDPipe,
	Patch,
	Post,
	Query,
	Req,
} from "@nestjs/common";
import { ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { ListParameters, listWindow } from "../../list-window.js";
import { input, operation } from "../../operation.js";
import { IdentityModule } from "../identity/identity.module.js";
import { TeamAccess } from "./access.js";
import { DefenceService } from "./defence.service.js";
import { DefenceSchedule } from "./defence-schedule.js";
import { DeliveryService } from "./delivery.service.js";
import { Observations } from "./observations.js";
import { RosterService } from "./roster.service.js";
import { TasksService } from "./tasks.service.js";

function TeamFilters() {
	return applyDecorators(
		ListParameters(),
		ApiQuery({
			name: "team",
			type: String,
			format: "uuid",
			required: false,
			description: "Return only this team within the authorized list.",
		}),
		ApiQuery({
			name: "q",
			type: String,
			required: false,
			description:
				"Search team, project, cohort or member within the authorized list.",
		}),
	);
}
function teamFilter(query: Record<string, unknown>) {
	return {
		...listWindow(query),
		q: input(z.string().trim().max(100).optional(), query.q),
	};
}
function teamId(query: Record<string, unknown>) {
	return input(z.uuid().optional(), query.team);
}
const manage = "administrator or assigned program lead",
	participate = "active team member or assigned mentor";
@ApiTags("Teams")
@Controller()
class TeamsController {
	constructor(
		@Inject(Observations) private readonly peers: Observations,
		@Inject(TeamAccess) private readonly access: TeamAccess,
		@Inject(RosterService) private readonly roster: RosterService,
		@Inject(TasksService) private readonly tasks: TasksService,
		@Inject(DeliveryService) private readonly delivery: DeliveryService,
		@Inject(DefenceSchedule) private readonly schedule: DefenceSchedule,
		@Inject(DefenceService) private readonly defence: DefenceService,
	) {}
	@Get("teams/:id/submission")
	@operation(
		"teamSubmission",
		"Read current proposals, frozen roster and own private evidence",
		participate,
		c.deliveryState,
		undefined,
		true,
		true,
	)
	submission(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.delivery.run(req, id);
	}
	@Post("teams/:id/submission")
	@operation(
		"recordTeamEvidence",
		"Propose, confirm or submit once by deadline. Assigned mentor may record a reasoned confirmation exception",
		participate,
		c.teamId,
		c.deliveryAction,
		true,
	)
	evidence(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.delivery.run(req, id, input(c.deliveryAction, body));
	}
	@ListParameters()
	@ApiQuery({ name: "scope", type: String, required: false })
	@Get("defence-sessions")
	@operation(
		"assignedDefenceSessions",
		"List scheduled team defences in assigned cohort tracks, including teams awaiting submission",
		"assigned evaluator",
		c.defenceSessions,
		undefined,
		false,
		true,
	)
	appointments(@Query() query: Record<string, unknown>, @Req() req: Request) {
		return this.schedule.list(req, {
			...listWindow(query),
			scope: input(z.uuid().optional(), query.scope),
		});
	}
	@Patch("teams/:id/defence")
	@operation(
		"scheduleTeamDefence",
		"Schedule or reschedule a future team defence, or cancel with null. Requires the current schedule revision and a reason. Audits and notifies the team.",
		manage,
		c.teamId,
		c.defenceAppointment,
		true,
	)
	scheduleTeam(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.schedule.save(req, id, input(c.defenceAppointment, body));
	}
	@ListParameters()
	@ApiQuery({ name: "scope", type: String, required: false })
	@Get("defences")
	@operation(
		"listDefences",
		"Read submitted contributions with pinned rubric and shared work",
		"assigned evaluator",
		c.defenceQueue,
		undefined,
		false,
		true,
	)
	cases(@Query() query: Record<string, unknown>, @Req() req: Request) {
		return this.defence.run(req, undefined, {
			...listWindow(query),
			scope: input(z.uuid().optional(), query.scope),
		});
	}
	@Post("defences/:id")
	@operation(
		"markDefence",
		"Record rubric levels once for a private contribution and its defence without publishing grades",
		"assigned evaluator",
		c.teamId,
		c.markDefence,
		true,
	)
	grade(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.defence.run(req, { id, marks: input(c.markDefence, body) });
	}
	@TeamFilters()
	@ApiQuery({
		name: "workspace",
		enum: ["admin", "lead"],
		required: false,
		description: "Narrow results to one authorized management role.",
	})
	@Get("teams")
	@operation(
		"manageTeams",
		"List a cursor page of teams in managed programs",
		manage,
		c.teamList,
		undefined,
		false,
		true,
	)
	list(@Query() query: Record<string, unknown>, @Req() req: Request) {
		const workspace = input(
			z.enum(["admin", "lead"]).optional(),
			query.workspace,
		);
		return this.access.run(req, (tx, user) =>
			this.access.list(
				tx,
				workspace
					? { ...user, grants: user.grants.filter((g) => g.role === workspace) }
					: user,
				"staff",
				undefined,
				teamId(query),
				teamFilter(query),
			),
		);
	}
	@Get("teams/plan")
	@operation(
		"teamPlan",
		"List eligible cohorts and published project versions",
		manage,
		c.teamPlan,
		undefined,
		false,
		true,
	)
	plan(@Req() req: Request) {
		return this.roster.plan(req);
	}
	@ListParameters()
	@Get("teams/options")
	@ApiQuery({ name: "cohort", type: String, format: "uuid" })
	@ApiQuery({ name: "version", type: String, format: "uuid" })
	@operation(
		"teamCandidates",
		"List scoped learners by cursor and assigned mentors",
		manage,
		c.teamCandidates,
		undefined,
		false,
		true,
	)
	options(@Req() req: Request, @Query() query: unknown) {
		const { after, take, ...params } = input(
			c.teamOptions.extend({
				after: z.uuid().optional(),
				take: z.coerce.number().int().min(1).max(51).optional(),
			}),
			query,
		);
		return this.roster.options(req, params, { after, take });
	}
	@Post("teams")
	@operation(
		"createTeam",
		"Confirm an audited team roster for the day 15 to 30 cohort project release, rejecting duplicate memberships",
		manage,
		c.teamId,
		c.createTeam,
	)
	create(@Req() req: Request, @Body() body: unknown) {
		const d = input(c.createTeam, body);
		return this.roster.save(req, d.id, d);
	}
	@Patch("teams/:id/members")
	@operation(
		"changeRoster",
		"Replace active membership at the expected revision and preserve prior assignments with a reason",
		manage,
		c.teamId,
		c.editTeam,
		true,
	)
	change(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.roster.save(req, id, input(c.editTeam, body));
	}
	@TeamFilters()
	@Get("learning/:id/teams")
	@operation(
		"learnerTeams",
		"Read a cursor page of teams for an owned enrollment",
		"active enrolled learner",
		c.teamList,
		undefined,
		true,
		true,
	)
	learner(
		@Query() query: Record<string, unknown>,
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.access.run(req, (tx, user) =>
			this.access.list(
				tx,
				user,
				"learner",
				id,
				teamId(query),
				teamFilter(query),
			),
		);
	}
	@TeamFilters()
	@Get("teams/assigned")
	@operation(
		"mentorTeams",
		"Read a cursor page of assigned teams",
		"assigned mentor",
		c.teamList,
		undefined,
		false,
		true,
	)
	mentor(@Query() query: Record<string, unknown>, @Req() req: Request) {
		return this.access.run(req, (tx, user) =>
			this.access.list(
				tx,
				user,
				"mentor",
				undefined,
				teamId(query),
				teamFilter(query),
			),
		);
	}
	@ListParameters()
	@ApiQuery({
		name: "taskAfter",
		type: String,
		format: "uuid",
		required: false,
	})
	@Get("teams/:id")
	@operation(
		"teamWorkspace",
		"Read the current brief, roster, shared tasks and recent events by cursor. Pass the last task ID as taskAfter for the next 50 tasks",
		participate,
		c.teamSpace,
		undefined,
		true,
		true,
	)
	workspace(
		@Query() query: Record<string, unknown>,
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.tasks.space(req, id, {
			...listWindow(query),
			taskAfter: input(z.uuid().optional(), query.taskAfter),
		});
	}
	@Post("teams/:id/tasks")
	@operation(
		"createProjectTask",
		"Create an owned task in an open team workspace with a unique identifier",
		participate,
		c.teamId,
		c.createTask,
		true,
	)
	task(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.tasks.create(req, id, input(c.createTask, body));
	}
	@Post("teams/:id/observations")
	@operation(
		"submitObservation",
		"Record one private observation per active teammate while open",
		"active learner",
		c.teamId,
		c.observePeer,
		true,
	)
	observe(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.peers.send(req, id, input(c.observePeer, body));
	}
	@ListParameters()
	@Get("teams/:id/observations")
	@operation(
		"peerObservations",
		"Read confidential observations by cursor with pending first",
		"assigned team mentor",
		c.peerQueue,
		undefined,
		true,
		true,
	)
	observations(
		@Query() query: unknown,
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.peers.review(req, id, undefined, listWindow(query));
	}
	@Post("teams/:id/observations/decision")
	@operation(
		"moderateObservation",
		"Verify or dismiss once with a private reason. No score changes",
		"assigned team mentor",
		c.teamId,
		c.verifyPeer,
		true,
	)
	decision(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.peers.review(req, id, input(c.verifyPeer, body));
	}
	@Patch("tasks/:id")
	@operation(
		"changeProjectTask",
		"Advance a shared task at its expected revision. Blockers and mentor reopening require a reason",
		participate,
		c.teamId,
		c.taskChange,
		true,
	)
	update(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.tasks.change(req, id, input(c.taskChange, body));
	}
}
@Module({
	imports: [IdentityModule],
	providers: [
		Observations,
		TeamAccess,
		RosterService,
		TasksService,
		DeliveryService,
		DefenceSchedule,
		DefenceService,
	],
	controllers: [TeamsController],
})
export class TeamsModule {}
