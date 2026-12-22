import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
	Param,
	ParseUUIDPipe,
	Post,
	Req,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { input, operation } from "../../operation.js";
import { Boards } from "./Boards.js";
@ApiTags("Assessments")
@Controller()
export class BoardsController {
	constructor(@Inject(Boards) private readonly service: Boards) {}
	@Get("academic-tracks/:id/leaderboard")
	@operation(
		"boardSettings",
		"Read track ranking settings",
		"administrator or assigned lead",
		c.boardSettings,
		undefined,
		true,
		true,
	)
	boardSettings(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.boardSettings(req, id);
	}
	@Post("leaderboard/settings")
	@operation(
		"updateBoard",
		"Version the track ranking policy",
		"administrator or assigned lead",
		c.result,
		c.boardPolicy,
		false,
		false,
	)
	updateBoard(@Req() req: Request, @Body() body: unknown) {
		return this.service.updateBoard(req, input(c.boardPolicy, body));
	}
	@Post("leaderboard/privacy")
	@operation(
		"privacy",
		"Set peer visibility",
		"enrolled learner",
		c.result,
		c.privacyChoice,
		false,
		false,
	)
	privacy(@Req() req: Request, @Body() body: unknown) {
		return this.service.privacy(req, input(c.privacyChoice, body));
	}
	@Post("leaderboard/report")
	@operation(
		"staffRankings",
		"Read suppressed alias rankings for one active track",
		"administrator or assigned lead",
		c.ranking,
		c.rankFilter,
	)
	staffRankings(@Req() req: Request, @Body() body: unknown) {
		return this.service.staffRankings(req, input(c.rankFilter, body));
	}
	@Post("leaderboard")
	@operation(
		"rankings",
		"Read private rank and eligible peers",
		"enrolled learner",
		c.ranking,
		c.rankFilter,
		false,
		false,
	)
	rankings(@Req() req: Request, @Body() body: unknown) {
		return this.service.rankings(req, input(c.rankFilter, body));
	}
}
