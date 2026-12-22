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
import { Profiles } from "./Profiles.js";
@ApiTags("Assessments")
@Controller()
export class ProfilesController {
	constructor(@Inject(Profiles) private readonly service: Profiles) {}
	@Get("learning/:id/academic-profile")
	@operation(
		"myProfile",
		"Read released evidence and graduation gates",
		"enrolled learner",
		c.academicProfile,
		undefined,
		true,
		true,
	)
	myProfile(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.myProfile(req, id);
	}
	@Get("academic-tracks/:id/competencies")
	@operation(
		"matrix",
		"List scoped competencies and released evidence",
		"assigned academic staff",
		c.matrix,
		undefined,
		true,
		true,
	)
	matrix(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.matrix(req, id);
	}
	@Post("competencies/:id/verify")
	@operation(
		"verify",
		"Record an evidence based level revision",
		"assigned academic staff",
		c.result,
		c.verifySkill,
		true,
		false,
	)
	verify(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.verify(req, id, input(c.verifySkill, body));
	}
}
