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
import { Attempts } from "./Attempts.js";
@ApiTags("Assessments")
@Controller()
export class AttemptsController {
	constructor(@Inject(Attempts) private readonly service: Attempts) {}
	@Get("learning/:id/assessments")
	@operation(
		"listTests",
		"List eligible assessments and permitted results",
		"enrolled learner",
		c.testList,
		undefined,
		true,
		true,
	)
	listTests(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.listTests(req, id);
	}
	@Post("assessments/:id/attempts")
	@operation(
		"startTest",
		"Start or resume an eligible attempt",
		"enrolled learner",
		c.testSession,
		c.startTest,
		true,
		false,
	)
	startTest(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.startTest(req, id, input(c.startTest, body));
	}
	@Post("attempts/:id/answers")
	@operation(
		"saveAnswers",
		"Synchronize a revisioned draft",
		"attempt owner",
		c.testSession,
		c.answerWrite,
		true,
		false,
	)
	saveAnswers(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.saveAnswers(req, id, input(c.answerWrite, body));
	}
	@Post("attempts/:id/submit")
	@operation(
		"submitTest",
		"Freeze responses and score objective questions",
		"attempt owner",
		c.testSession,
		c.answerWrite,
		true,
		false,
	)
	submitTest(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.submitTest(req, id, input(c.answerWrite, body));
	}
}
