import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
	Param,
	ParseUUIDPipe,
	Post,
	Query,
	Req,
} from "@nestjs/common";
import { ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { input, operation } from "../../operation.js";
import { Outcomes } from "./outcomes.js";
import { Talent } from "./talent.js";
@ApiTags("Outcomes")
@Controller()
export class OutcomesController {
	constructor(
		@Inject(Outcomes) private readonly o: Outcomes,
		@Inject(Talent) private readonly t: Talent,
	) {}
	@Get("certificates/:id/download")
	@ApiQuery({ name: "ref", type: String, format: "uuid" })
	@operation(
		"activeCertificate",
		"Authorize a short-lived private download for the current active certificate",
		"learner owner or assigned lead",
		c.certificateFile,
		undefined,
		true,
		true,
	)
	activeCertificate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query("ref", ParseUUIDPipe) ref: string,
	) {
		return this.o.download(req, id, ref);
	}
	@Get("certificates/:id")
	@ApiQuery({ name: "ref", type: String, format: "uuid" })
	@operation(
		"downloadCertificate",
		"Download active private certificate PDF by enrollment and reference",
		"learner owner or assigned lead",
		c.legacyCertificate,
		undefined,
		true,
		true,
	)
	download(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query("ref", ParseUUIDPipe) ref: string,
	) {
		return this.o.download(req, id, ref, true);
	}
	@Get("graduation-decisions/:id")
	@operation(
		"graduationStatus",
		"Read graduation status and role-specific evidence",
		"learner owner, assigned evaluator or lead",
		c.graduationStatus,
		undefined,
		true,
		true,
	)
	graduationStatus(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.o.status(req, id);
	}
	@Post("graduation-decisions/:id/reviews")
	@operation(
		"evaluateOutcome",
		"Record private daily exercise and professionalism levels",
		"assigned evaluator",
		c.outcomeId,
		c.submitMarks,
		true,
		false,
	)
	evaluateOutcome(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.o.review(req, id, input(c.submitMarks, body));
	}
	@Post("graduation-decisions/:id")
	@operation(
		"confirmGraduation",
		"Confirm the current evidence snapshot and notify the learner",
		"assigned lead",
		c.outcomeId,
		c.decideGraduation,
		true,
		false,
	)
	confirmGraduation(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.o.decide(req, id, input(c.decideGraduation, body));
	}
	@Post("certificates/:id")
	@operation(
		"changeCertificate",
		"Issue, revoke or reissue a private certificate for an enrollment",
		"assigned lead",
		c.outcomeId,
		c.certificateChange,
		true,
		false,
	)
	changeCertificate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.o.certificate(req, id, input(c.certificateChange, body));
	}
	@Post("staff/academic-export")
	@operation(
		"academicExport",
		"Audit and export up to 500 academic records",
		"admin or assigned lead",
		c.rosterCsv,
		c.exportAcademics,
		false,
		false,
	)
	academicExport(@Req() req: Request, @Body() body: unknown) {
		return this.o.export(req, input(c.exportAcademics, body));
	}
	@Get("talent-cases/:id/reviewers")
	@ApiQuery({ name: "after", type: String, required: false })
	@ApiQuery({ name: "size", enum: ["10", "20", "50"], required: false })
	@operation(
		"availableReviewers",
		"List reviewers for a graduate",
		"assigned lead",
		c.talentOptions,
		undefined,
		true,
		true,
	)
	availableReviewers(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query() query: unknown,
	) {
		const q = input(c.candidateQuery.pick({ after: true, size: true }), query);
		return this.t.options(req, id, q.after, Number(q.size ?? 100));
	}
	@Post("talent-cases/:id/assign")
	@operation(
		"assignCandidate",
		"Assign an approved snapshot and freeze verified competencies with published evaluator feedback",
		"assigned lead",
		c.outcomeId,
		c.assignCandidate,
		true,
		false,
	)
	assignCandidate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.t.assign(req, id, input(c.assignCandidate, body));
	}
	@Get("talent-cases/comparison")
	@ApiQuery({ name: "left", type: String, format: "uuid" })
	@ApiQuery({ name: "right", type: String, format: "uuid" })
	@operation(
		"compareAssignedCases",
		"Read two distinct currently assigned graduation snapshots without recommendation data",
		"assigned talent reviewer",
		c.releasedPair,
		undefined,
		false,
		true,
	)
	compare(@Req() req: Request, @Query() q: unknown) {
		return this.t.compare(req, input(c.compareCases, q));
	}
	@Get("talent-cases/:id/timeline")
	@operation(
		"candidateTimeline",
		"Read the assigned case’s frozen competency evidence and published evaluator feedback. No draft or private verification notes.",
		"assigned talent reviewer",
		c.competencyTimeline,
		undefined,
		false,
		true,
	)
	candidateTimeline(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.t.timeline(req, id);
	}
	@Get("talent-cases/page")
	@ApiQuery({ name: "after", type: String, required: false })
	@ApiQuery({
		name: "track",
		type: String,
		required: false,
		description: "Exact assigned track title from the available track filters.",
	})
	@ApiQuery({ name: "selected", type: String, required: false })
	@ApiQuery({ name: "size", enum: ["10", "20", "50"], required: false })
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({
		name: "status",
		enum: [...c.recommendationState.options, "pendingResult"],
		required: false,
	})
	@operation(
		"candidatePage",
		"Search assigned cases by name, track and latest recommendation. Pass next as the exclusive after cursor.",
		"assigned talent reviewer",
		c.candidatePage,
		undefined,
		false,
		true,
	)
	candidatePage(@Req() req: Request, @Query() query: unknown) {
		return this.t.pool(req, undefined, input(c.candidateQuery, query));
	}
	@Get("talent-cases")
	@operation(
		"candidatePool",
		"Read up to 100 explicitly assigned packets",
		"assigned talent reviewer",
		c.candidateList,
		undefined,
		false,
		true,
	)
	candidatePool(@Req() req: Request) {
		return this.t.pool(req).then((p) => p.items);
	}
	@Post("talent-cases/:id")
	@operation(
		"reviewCandidate",
		"Confirm private panel recommendation without contacting candidate",
		"assigned talent reviewer",
		c.candidateList,
		c.panelDecision,
		true,
		false,
	)
	reviewCandidate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.t
			.pool(req, { id, body: input(c.panelDecision, body) })
			.then((p) => p.items);
	}
}
