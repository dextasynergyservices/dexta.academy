import {
	Controller,
	Get,
	Post,
	Patch,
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
import { CohortsService } from "./cohorts.service.js";
const scope = "admin or assigned program lead";
@ApiTags("Cohorts")
@Controller()
export class CohortsController {
	constructor(
		@Inject(CohortsService) private readonly service: CohortsService,
	) {}
	@Get("cohorts")
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@ApiQuery({
		name: "programId",
		type: String,
		format: "uuid",
		required: false,
	})
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({ name: "state", enum: c.cohortState.options, required: false })
	@operation(
		"listCohorts",
		"List program cohorts",
		scope,
		c.cohortPage,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query() query: unknown) {
		return this.service.list(req, input(c.cohortFilter, query));
	}
	@Get("programs/:id/offerings")
	@operation(
		"getOfferingOptions",
		"Read eligible tracks, mentors and versions",
		scope,
		c.offeringOptions,
		undefined,
		true,
		true,
	)
	options(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.options(req, id);
	}
	@Get("cohorts/:id")
	@operation(
		"getCohort",
		"Read cohort schedule and readiness",
		scope,
		c.cohortDetail,
		undefined,
		true,
		true,
	)
	get(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.get(req, id);
	}
	@Post("cohorts")
	@operation(
		"createCohort",
		"Create a draft cohort",
		scope,
		c.cohortDetail,
		c.createCohort,
	)
	create(@Req() req: Request, @Body() data: unknown) {
		return this.service.save(req, input(c.createCohort, data));
	}
	@Patch("cohorts/:id")
	@operation(
		"editCohort",
		"Update a draft or scheduled cohort",
		scope,
		c.cohortDetail,
		c.editCohort,
		true,
	)
	edit(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.save(req, input(c.editCohort, data), id);
	}
	@Post("cohorts/:id/schedule")
	@operation(
		"scheduleCohort",
		"Schedule a cohort with a reason",
		scope,
		c.cohortDetail,
		c.lifecycle,
		true,
	)
	schedule(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.change(req, id, "schedule", input(c.lifecycle, data));
	}
	@Post("cohorts/:id/activate")
	@operation(
		"activateCohort",
		"Activate a cohort with a reason",
		scope,
		c.cohortDetail,
		c.lifecycle,
		true,
	)
	activate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.change(req, id, "activate", input(c.lifecycle, data));
	}
	@Post("cohorts/:id/complete")
	@operation(
		"completeCohort",
		"Complete a cohort with a reason",
		scope,
		c.cohortDetail,
		c.lifecycle,
		true,
	)
	complete(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.change(req, id, "complete", input(c.lifecycle, data));
	}
	@Post("cohorts/:id/archive")
	@operation(
		"archiveCohort",
		"Archive a cohort with a reason",
		scope,
		c.cohortDetail,
		c.lifecycle,
		true,
	)
	archive(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.change(req, id, "archive", input(c.lifecycle, data));
	}
	@Post("cohorts/:id/cancel")
	@operation(
		"cancelCohort",
		"Cancel a cohort with a reason",
		scope,
		c.cohortDetail,
		c.lifecycle,
		true,
	)
	cancel(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.change(req, id, "cancel", input(c.lifecycle, data));
	}
}
