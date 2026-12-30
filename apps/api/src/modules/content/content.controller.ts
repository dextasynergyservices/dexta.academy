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
import { ContentService } from "./content.service.js";

const scope = "admin or assigned program lead";
@ApiTags("Content")
@Controller()
export class ContentController {
	constructor(
		@Inject(ContentService) private readonly service: ContentService,
	) {}
	@Get("content/search")
	@ApiQuery({ name: "workspace", enum: ["admin", "lead"] })
	@ApiQuery({
		name: "q",
		type: String,
		description:
			"Literal case-insensitive title fragment, 2 to 100 characters.",
	})
	@operation(
		"searchPublishedContent",
		"Find up to ten matching published courses, lessons and projects in active programs. Narrow the query when more is true. Titles and identifiers only.",
		scope,
		c.contentMatches,
		undefined,
		false,
		true,
	)
	search(@Req() req: Request, @Query() query: unknown) {
		return this.service.search(req, input(c.contentLookup, query));
	}
	@Get("business-policies")
	@operation(
		"businessRules",
		"Read the current operational defaults for new cohorts",
		"admin",
		c.businessPolicy,
		undefined,
		false,
		true,
	)
	rules(@Req() req: Request) {
		return this.service.rules(req);
	}
	@Post("business-policies")
	@operation(
		"publishBusinessRules",
		"Publish a new immutable revision for future cohorts with an audit reason. Stale revisions conflict.",
		"admin",
		c.businessPolicy,
		c.publishRules,
	)
	publishRules(@Req() req: Request, @Body() body: unknown) {
		return this.service.rules(req, input(c.publishRules, body));
	}
	@Get("grading-assignments/:id")
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@operation(
		"gradingAssignments",
		"List twenty program leads with grading rights for a track",
		"admin",
		c.gradingList,
		undefined,
		true,
		true,
	)
	assignments(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query("after") after?: string,
	) {
		return this.service.grading(req, id, input(z.uuid().optional(), after));
	}
	@Post("grading-assignments/:id")
	@operation(
		"setGradingAssignment",
		"Grant or revoke grading on one track for an active program lead with audit reason",
		"admin",
		c.gradingList,
		c.gradingChange,
		true,
	)
	assign(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.grading(
			req,
			id,
			undefined,
			input(c.gradingChange, data),
		);
	}
	@Get("versions")
	@ApiQuery({ name: "trackId", type: String, format: "uuid" })
	@ApiQuery({ name: "kind", enum: ["curriculum", "policy"] })
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@operation(
		"listVersions",
		"List track version history",
		scope,
		c.versionPage,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query() query: unknown) {
		return this.service.list(req, input(c.versionQuery, query));
	}
	@Get("versions/:id")
	@operation(
		"getVersion",
		"Read an authoring version",
		scope,
		c.versionDetail,
		undefined,
		true,
		true,
	)
	get(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.get(req, id);
	}
	@Post("versions")
	@operation(
		"createDraft",
		"Start a draft or clone a published version",
		scope,
		c.versionDetail,
		c.draftInput,
	)
	create(@Req() req: Request, @Body() data: unknown) {
		return this.service.create(req, input(c.draftInput, data));
	}
	@Patch("versions/:id")
	@operation(
		"editDraft",
		"Update an unpublished version",
		scope,
		c.versionDetail,
		c.draftEdit,
		true,
	)
	edit(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.edit(req, id, input(c.draftEdit, data));
	}
	@Post("versions/:id/publish")
	@operation(
		"publishVersion",
		"Publish an immutable snapshot",
		scope,
		c.versionDetail,
		c.publishInput,
		true,
	)
	publish(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.publish(req, id, input(c.publishInput, data));
	}
	@Post("versions/:id/discard")
	@operation(
		"discardContentDraft",
		"Delete only the confirmed unpublished draft at the expected revision and audit the reason",
		scope,
		c.discardedDraft,
		c.discardDraft,
		true,
	)
	discard(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.discard(req, id, input(c.discardDraft, data));
	}
	@Post("versions/:id/retire")
	@operation(
		"retireVersion",
		"Retire a version for new assignments",
		scope,
		c.versionDetail,
		c.retireInput,
		true,
	)
	retire(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.retire(req, id, input(c.retireInput, data).reason);
	}
}
