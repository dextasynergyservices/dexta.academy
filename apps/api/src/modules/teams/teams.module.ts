import * as c from "@dexta/pkg-contracts";
import {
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
import { input, operation } from "../../operation.js";
import { IdentityModule } from "../identity/identity.module.js";
import { TeamAccess } from "./access.js";
import { DefenceService } from "./defence.service.js";
import { DeliveryService } from "./delivery.service.js";
import { Observations } from "./observations.js";
import { RosterService } from "./roster.service.js";
import { TasksService } from "./tasks.service.js";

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
	@Get("defences")
	@operation(
		"listDefences",
		"Read up to 100 submitted contributions with pinned rubric and shared work",
		"assigned evaluator",
		c.defenceQueue,
		undefined,
		false,
		true,
	)
	cases(@Req() req: Request) {
		return this.defence.run(req);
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
	@Get("teams")
	@operation(
		"manageTeams",
		"List up to 100 teams in managed programs",
		manage,
		c.teamList,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request) {
		return this.access.run(req, (tx, user) =>
			this.access.list(tx, user, "staff"),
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
	@Get("teams/options")
	@ApiQuery({ name: "cohort", type: String, format: "uuid" })
	@ApiQuery({ name: "version", type: String, format: "uuid" })
	@operation(
		"teamCandidates",
		"List up to 500 scoped learners by track and 100 assigned mentors",
		manage,
		c.teamCandidates,
		undefined,
		false,
		true,
	)
	options(@Req() req: Request, @Query() query: unknown) {
		return this.roster.options(req, input(c.teamOptions, query));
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
	@Get("learning/:id/teams")
	@operation(
		"learnerTeams",
		"Read up to 100 teams for an owned enrollment",
		"active enrolled learner",
		c.teamList,
		undefined,
		true,
		true,
	)
	learner(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.access.run(req, (tx, user) =>
			this.access.list(tx, user, "learner", id),
		);
	}
	@Get("teams/assigned")
	@operation(
		"mentorTeams",
		"Read up to 100 assigned teams",
		"assigned mentor",
		c.teamList,
		undefined,
		false,
		true,
	)
	mentor(@Req() req: Request) {
		return this.access.run(req, (tx, user) =>
			this.access.list(tx, user, "mentor"),
		);
	}
	@Get("teams/:id")
	@operation(
		"teamWorkspace",
		"Read the current brief, roster, shared tasks and 30 recent events",
		participate,
		c.teamSpace,
		undefined,
		true,
		true,
	)
	workspace(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.tasks.space(req, id);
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
	@Get("teams/:id/observations")
	@operation(
		"peerObservations",
		"Read up to 100 confidential observations with pending first",
		"assigned team mentor",
		c.peerQueue,
		undefined,
		true,
		true,
	)
	observations(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.peers.review(req, id);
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
		DefenceService,
	],
	controllers: [TeamsController],
})
export class TeamsModule {}
