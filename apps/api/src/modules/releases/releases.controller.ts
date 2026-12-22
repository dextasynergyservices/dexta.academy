import {
	Controller,
	Get,
	Post,
	Inject,
	Req,
	Body,
	Param,
	ParseUUIDPipe,
	Query,
} from "@nestjs/common";
import { ApiTags, ApiQuery } from "@nestjs/swagger";
import type { Request } from "express";
import * as c from "@dexta/pkg-contracts";
import { input, operation } from "../../operation.js";
import { ReleasesService } from "./releases.service.js";
const scope = "admin or assigned lead";
@ApiTags("Releases")
@Controller()
export class ReleasesController {
	constructor(
		@Inject(ReleasesService) private readonly service: ReleasesService,
	) {}
	@Get("activities")
	@ApiQuery({ name: "scope", type: String, format: "uuid" })
	@operation(
		"getActivities",
		"Read lesson schedule and effective windows",
		scope,
		c.schedule,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query("scope", ParseUUIDPipe) id: string) {
		return this.service.list(req, id);
	}
	@Post("releases")
	@operation(
		"createRelease",
		"Schedule a lesson release draft",
		scope,
		c.result,
		c.releaseInput,
	)
	create(@Req() req: Request, @Body() data: unknown) {
		return this.service.create(req, input(c.releaseInput, data));
	}
	@Post("releases/:id/open")
	@operation(
		"openRelease",
		"Publish or reopen a scheduled window",
		scope,
		c.result,
		c.releaseChange,
		true,
	)
	open(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, id, "open", input(c.releaseChange, body));
	}
	@Post("releases/:id/close")
	@operation(
		"closeRelease",
		"Close an activity",
		scope,
		c.result,
		c.releaseChange,
		true,
	)
	close(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, id, "close", input(c.releaseChange, body));
	}
	@Post("releases/:id/overrides")
	@operation(
		"overridesRelease",
		"Grant a learner or assigned team window",
		scope,
		c.result,
		c.grantWindow,
		true,
	)
	overrides(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(
			req,
			id,
			"overrides",
			input(c.grantWindow, body),
		);
	}
}
