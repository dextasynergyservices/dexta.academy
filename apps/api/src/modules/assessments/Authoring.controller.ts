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
import { Authoring } from "./Authoring.js";
@ApiTags("Assessments")
@Controller()
export class AuthoringController {
	constructor(@Inject(Authoring) private readonly service: Authoring) {}
	@Get("academic-tracks")
	@operation(
		"academicTracks",
		"List authorized assessment workspaces",
		"assigned staff",
		c.academicScopes,
		undefined,
		false,
		true,
	)
	academicTracks(@Req() req: Request) {
		return this.service.academicTracks(req);
	}
	@Get("academic-tracks/:id/assessments")
	@operation(
		"assessments",
		"Read protected assessment editions",
		"lead or assigned author",
		c.assessmentList,
		undefined,
		true,
		true,
	)
	assessments(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.assessments(req, id);
	}
	@Post("assessments")
	@operation(
		"saveAssessment",
		"Save or publish an assessment edition",
		"lead or assigned author",
		c.edition,
		c.assessmentWrite,
		false,
		false,
	)
	saveAssessment(@Req() req: Request, @Body() body: unknown) {
		return this.service.saveAssessment(req, input(c.assessmentWrite, body));
	}
}
