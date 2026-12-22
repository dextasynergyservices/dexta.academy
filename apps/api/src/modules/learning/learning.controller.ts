import {
	Controller,
	Get,
	Post,
	Inject,
	Req,
	Body,
	Param,
	ParseUUIDPipe,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import * as c from "@dexta/pkg-contracts";
import { input, operation } from "../../operation.js";
import { LearningService } from "./learning.service.js";
@ApiTags("Learning")
@Controller("learning")
export class LearningController {
	constructor(
		@Inject(LearningService) private readonly service: LearningService,
	) {}
	@Get()
	@operation(
		"learningHome",
		"Read own active pathways",
		"enrolled learner",
		c.learningHome,
		undefined,
		false,
		true,
	)
	home(@Req() req: Request) {
		return this.service.home(req);
	}
	@Post(":id/material")
	@operation(
		"downloadMaterial",
		"Issue a signed URL for an open lesson attachment",
		"enrolled learner",
		c.signed,
		c.materialRequest,
		true,
	)
	material(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		const data = input(c.materialRequest, body);
		return this.service.material(req, id, data.version, data.resource);
	}
	@Get(":id")
	@operation(
		"getPathway",
		"Read assigned curriculum and confirmed progress",
		"enrolled learner",
		c.pathway,
		undefined,
		true,
		true,
	)
	get(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.get(req, id);
	}
	@Post("sync")
	@operation(
		"syncProgress",
		"Record idempotent learner confirmations",
		"enrolled learner",
		c.ok,
		c.syncBatch,
	)
	sync(@Req() req: Request, @Body() body: unknown) {
		return this.service.sync(req, input(c.syncBatch, body).changes);
	}
}
