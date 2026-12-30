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
import { z } from "zod";
import { input, operation } from "../../operation.js";
import { EnrollmentsService } from "./enrollments.service.js";

const scope = "admin or assigned lead";
@ApiTags("Enrollments")
@Controller()
export class EnrollmentsController {
	constructor(
		@Inject(EnrollmentsService) private readonly service: EnrollmentsService,
	) {}
	@Get("staff/totals")
	@operation(
		"staffTotals",
		"Count active enrollments and occupied tracks across authorized scopes. Progress, checks awaiting review and learners with blockers or overdue work use fresh rollups only. Compare measured with total before displaying aggregates.",
		"admin, assigned mentor or lead",
		c.staffTotals,
		undefined,
		false,
		true,
	)
	totals(@Req() req: Request) {
		return this.service.totals(req);
	}
	@Get("cohorts/:id/dashboard")
	@ApiQuery({
		name: "support",
		enum: ["open", "paused"],
		required: false,
		description:
			"Limit all metrics and learner rows to open support cases or current pauses.",
	})
	@ApiQuery({
		name: "enrollment",
		type: String,
		format: "uuid",
		required: false,
		description:
			"Restrict the report to one active enrollment within the authorized track.",
	})
	@ApiQuery({ name: "scope", type: String, format: "uuid" })
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({
		name: "sort",
		enum: c.rosterSort.options,
		required: false,
		description:
			"Sort before pagination. Prefix with - for descending. Reset after when changing sort.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@operation(
		"cohortDashboard",
		"Read track metrics and learners by cursor",
		"assigned mentor, lead or admin",
		c.reportPage,
		undefined,
		true,
		true,
	)
	report(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query() q: unknown,
	) {
		return this.service.report(req, id, input(c.reportQuery, q));
	}
	@Get("staff/audit")
	@ApiQuery({ name: "scope", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "topic", enum: c.auditTopic.options, required: false })
	@ApiQuery({ name: "day", type: String, format: "date", required: false })
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({
		name: "sort",
		enum: c.rosterSort.options,
		required: false,
		description:
			"Sort before pagination. Prefix with - for descending. Reset after when changing sort.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@operation(
		"academicHistory",
		"Read the newest redacted academic operations across tracks or by scope, topic and Lagos date. Use next as the after cursor.",
		"admin",
		c.auditPage,
		undefined,
		false,
		true,
	)
	audit(@Req() req: Request, @Query() q: unknown) {
		return this.service.audit(req, input(c.auditFilter, q));
	}
	@Post("staff/support")
	@operation(
		"scanSupport",
		"Check up to 100 local synthetic learners for support needs",
		"assigned mentor, lead or admin",
		c.reportPage,
		c.supportScope,
	)
	scan(@Req() req: Request, @Body() d: unknown) {
		return this.service.scan(req, input(c.supportScope, d));
	}
	@Post("staff/support/:id")
	@operation(
		"reviewSupport",
		"Acknowledge or resolve a local support case",
		"assigned mentor, lead or admin",
		c.supportResult,
		c.supportChange,
		true,
	)
	support(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() d: unknown,
	) {
		return this.service.support(req, id, input(c.supportChange, d));
	}
	@Post("staff/pauses/:id")
	@operation(
		"pauseSupport",
		"Pause local support monitoring until a future time or resume early with null, reason and current revision",
		scope,
		c.supportResult,
		c.supportPause,
		true,
	)
	pause(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() d: unknown,
	) {
		return this.service.support(req, id, input(c.supportPause, d));
	}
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
	@ApiQuery({
		name: "workspace",
		enum: ["admin", "lead", "mentor"],
		required: false,
		description: "Narrow roster search to one granted staff role.",
	})
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({
		name: "sort",
		enum: c.rosterSort.options,
		required: false,
		description:
			"Sort before pagination. Prefix with - for descending. Reset after when changing sort.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "scope", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({
		name: "attention",
		enum: ["delayed", "blocked", "awaiting"],
		required: false,
	})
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
		const { workspace, ...filters } = input(
			c.rosterQuery.extend({
				workspace: z.enum(["admin", "lead", "mentor"]).optional(),
			}),
			query,
		);
		return this.service.list(req, filters, undefined, workspace);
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
	@Get("enrollments/:id/progress-evidence")
	@operation(
		"getEnrollmentProgressEvidence",
		"Read the latest 100 published activities and 100 held workshops plus active support indicators for one scoped enrollment. Excludes answers, marks, private notes and reflections.",
		"admin, lead or assigned mentor",
		c.progressEvidence,
		undefined,
		true,
		true,
	)
	evidence(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.evidence(req, id);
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
