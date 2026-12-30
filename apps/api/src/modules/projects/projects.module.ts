import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
	Module,
	Param,
	ParseUUIDPipe,
	Post,
	Query,
	Req,
} from "@nestjs/common";
import { ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ListParameters, listWindow } from "../../list-window.js";
import { input, operation } from "../../operation.js";
import { FilesModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { ReleasesModule } from "../releases/releases.module.js";
import { ProjectReviewService } from "./project-review.service.js";
import { ProjectsService } from "./projects.service.js";
import { WorkService } from "./work.service.js";

const grant = "admin or assigned program lead";
@ApiTags("Projects")
@Controller("projects")
class ProjectsController {
	constructor(
		@Inject(ProjectsService) private readonly service: ProjectsService,
	) {}
	@Get()
	@ApiQuery({ name: "program", format: "uuid", type: String })
	@ApiQuery({
		name: "version",
		format: "uuid",
		type: String,
		required: false,
		description: "Show a specific version in this authorized program.",
	})
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "archive", enum: ["active", "all"], required: false })
	@ApiQuery({ name: "after", format: "uuid", type: String, required: false })
	@operation(
		"listProjects",
		"List project versions and eligible tracks and published rubrics",
		grant,
		c.projectPage,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query() query: unknown) {
		return this.service.list(req, input(c.projectFilter, query));
	}
	@Post()
	@operation(
		"saveProjectDraft",
		"Create or clone with revision zero and a new UUID, or update an existing draft with its current revision",
		grant,
		c.projectVersion,
		c.projectWrite,
	)
	save(@Req() req: Request, @Body() body: unknown) {
		return this.service.save(req, input(c.projectWrite, body));
	}
	@Post(":id/discard")
	@operation(
		"discardProjectDraft",
		"Delete only a confirmed unpublished project draft at its expected revision and audit the reason",
		grant,
		c.discardedDraft,
		c.discardBrief,
		true,
	)
	discard(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.discard(req, id, input(c.discardBrief, body));
	}
	@Post(":id/state")
	@operation(
		"changeProjectState",
		"Publish a draft or retire a published brief at the expected revision. Preserves prior evidence and records an audit event",
		grant,
		c.projectVersion,
		c.projectTransition,
		true,
	)
	change(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, id, input(c.projectTransition, body));
	}
}
@ApiTags("Projects")
@Controller()
class AssignmentsController {
	constructor(
		@Inject(ProjectsService) private readonly projects: ProjectsService,
		@Inject(WorkService) private readonly work: WorkService,
		@Inject(ProjectReviewService) private readonly review: ProjectReviewService,
	) {}
	@Post("assignments/:id/repository")
	@operation(
		"bindAssignmentRepository",
		"Verify and bind one installed GitHub repository to an active assignment. A second binding conflicts.",
		"admin",
		c.boundAssignment,
		c.repositoryBinding,
		true,
	)
	bind(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.review.bind(req, id, input(c.repositoryBinding, data));
	}
	@Get("submissions/:id/repository")
	@ApiQuery({ name: "role", enum: ["lead", "mentor"] })
	@operation(
		"repositoryMetadata",
		"Compare frozen evidence with verified GitHub metadata",
		"assigned mentor or lead",
		c.repositoryStatus,
		undefined,
		true,
		true,
	)
	metadata(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query("role") role: string,
	) {
		return this.review.metadata(req, id, role === "lead");
	}
	@ListParameters()
	@Get("projects/:id/targets")
	@ApiQuery({ name: "program", type: String, format: "uuid" })
	@operation(
		"projectTargets",
		"List eligible learners by cursor and scoped mentors for a published version",
		grant,
		c.targets,
		undefined,
		true,
		true,
	)
	targets(
		@Query() query: unknown,
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query("program", ParseUUIDPipe) program: string,
	) {
		return this.projects.targets(req, program, id, listWindow(query));
	}
	@Post("assignments")
	@operation(
		"assignProject",
		"Confirm a published version and open an audited individual release with a unique assignment ID",
		grant,
		c.projectReceipt,
		c.assignProject,
	)
	assign(@Req() req: Request, @Body() body: unknown) {
		return this.projects.assign(req, input(c.assignProject, body));
	}
	@Get("learning/:id/projects")
	@operation(
		"myProjects",
		"Read personal project windows, evidence drafts and previous submissions",
		"active enrolled learner",
		c.workList,
		undefined,
		true,
		true,
	)
	list(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.work.list(req, id);
	}
	@Post("assignments/:id/submissions")
	@operation(
		"saveProjectEvidence",
		"Save draft evidence with a new UUID or update an open draft using its expected revision",
		"assigned learner",
		c.submission,
		c.draftEvidence,
		true,
	)
	save(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.work.save(req, id, input(c.draftEvidence, body));
	}
	@Post("submissions/:id/submit")
	@operation(
		"submitProjectEvidence",
		"Freeze the saved revision and enqueue review once. Retries return the same submission",
		"assigned learner",
		c.submission,
		c.submitEvidence,
		true,
	)
	submit(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.work.submit(req, id, input(c.submitEvidence, body).revision);
	}
	@ListParameters()
	@Get("project-publications/:id")
	@operation(
		"projectPublications",
		"List a cursor page of unpublished mentor reviews in this cohort track",
		"assigned program lead",
		c.reviewWork,
		undefined,
		true,
		true,
	)
	publications(
		@Query() query: Record<string, unknown>,
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.review.list(req, id, true, listWindow(query));
	}
	@Post("submissions/:id/recommend")
	@operation(
		"recommendProject",
		"Send a private rubric decision to the program lead at the expected revision",
		"assigned mentor",
		c.projectReceipt,
		c.recommendation,
		true,
	)
	recommend(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.review.evaluate(req, id, input(c.recommendation, body));
	}
	@Post("submissions/:id/publish")
	@operation(
		"publishProjectReview",
		"Publish the exact reviewed revision once with an audited reason and notify the learner",
		"assigned program lead",
		c.projectReceipt,
		c.publishVerdict,
		true,
	)
	publishReview(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.review.evaluate(req, id, input(c.publishVerdict, body));
	}
	@Post("project-publications/:id/file")
	@operation(
		"publicationEvidence",
		"Sign an evidence file only for the assignment currently awaiting publication",
		"assigned program lead",
		c.signed,
		c.projectFile,
		true,
	)
	publicationFile(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.review.download(req, id, input(c.projectFile, body).file, true);
	}
	@ListParameters()
	@Get("project-reviews/:id")
	@operation(
		"projectReviews",
		"List a cursor page of pending submissions with pinned criteria for the assigned cohort track",
		"assigned mentor",
		c.reviewWork,
		undefined,
		true,
		true,
	)
	reviews(
		@Query() query: Record<string, unknown>,
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
	) {
		return this.review.list(req, id, false, listWindow(query));
	}
	@Post("submissions/:id/changes")
	@operation(
		"requestProjectChanges",
		"Record one learner-visible revision request without editing submitted evidence",
		"assigned mentor",
		c.projectReceipt,
		c.requestRevision,
		true,
	)
	changes(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.review.request(
			req,
			id,
			input(c.requestRevision, body).feedback,
		);
	}
	@Post("submissions/:id/file")
	@operation(
		"downloadProjectFile",
		"Authorize a short-lived link to an approved submitted file",
		"assigned mentor",
		c.signed,
		c.projectFile,
		true,
	)
	file(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.review.download(req, id, input(c.projectFile, body).file);
	}
}
@Module({
	imports: [IdentityModule, FilesModule, ReleasesModule],
	providers: [ProjectsService, WorkService, ProjectReviewService],
	controllers: [ProjectsController, AssignmentsController],
})
export class ProjectsModule {}
