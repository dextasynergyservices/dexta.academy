import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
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
import { EnrollmentsService } from "./enrollments.service.js";

const scope = "admin or assigned lead";
@ApiTags("Enrollments")
@Controller()
export class EnrollmentsController {
	constructor(
		@Inject(EnrollmentsService) private readonly service: EnrollmentsService,
	) {}
	@Get("staff")
	@operation(
		"getStaffScopes",
		"Read assigned cohort tracks",
		"admin, lead or assigned mentor",
		c.staffList,
		undefined,
		false,
		true,
	)
	staff(@Req() req: Request) {
		return this.service.staff(req);
	}
	@Post("staff/review-oversight")
	@operation(
		"reviewOversight",
		"List submission status without answers or grades",
		"admin",
		c.reviewOversight,
		c.oversightPage,
		false,
		false,
	)
	oversight(@Req() req: Request, @Body() body: unknown) {
		return this.service.oversight(req, input(c.oversightPage, body));
	}
	@Get("enrollments")
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "scope", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({ name: "state", enum: c.enrollmentState.options, required: false })
	@operation(
		"listEnrollments",
		"Read scoped roster",
		"admin, lead or assigned mentor",
		c.roster,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query() query: unknown) {
		return this.service.list(req, input(c.rosterQuery, query));
	}
	@Post("enrollments/:id/transfer-preview")
	@operation(
		"previewTransfer",
		"Review completed lessons for a transfer",
		scope,
		c.transferPreview,
		c.transferRequest,
		true,
	)
	previewTransfer(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.preview(
			req,
			id,
			input(c.transferRequest, body).destination,
		);
	}
	@Post("enrollments/export")
	@operation(
		"exportRoster",
		"Export filtered roster with verified emails",
		scope,
		c.rosterCsv,
		c.rosterExport,
	)
	exportRoster(@Req() req: Request, @Body() body: unknown) {
		return this.service.exportRoster(req, input(c.rosterExport, body));
	}
	@Get("enrollments/:id/project-totals")
	@operation(
		"getEnrollmentProjectTotals",
		"Count individual assignments and published reviews for the current curriculum. Excludes evidence, marks and private feedback.",
		"admin, lead or assigned mentor",
		c.projectTotals,
		undefined,
		true,
		true,
	)
	projects(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.projects(req, id);
	}
	@Get("enrollments/:id")
	@operation(
		"getEnrollment",
		"Read one scoped enrollment",
		"admin, lead or assigned mentor",
		c.roster,
		undefined,
		true,
		true,
	)
	get(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.list(req, {}, id);
	}
	@Post("enrollments")
	@operation(
		"enrollLearner",
		"Reserve one seat for a verified learner",
		scope,
		c.result,
		c.enroll,
	)
	create(@Req() req: Request, @Body() data: unknown) {
		return this.service.create(req, input(c.enroll, data));
	}
	@Patch("enrollments/:id")
	@operation(
		"changeEnrollment",
		"Change learner membership with a reason",
		scope,
		c.result,
		c.enrollmentChange,
		true,
	)
	edit(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.change(req, id, input(c.enrollmentChange, data));
	}
}
