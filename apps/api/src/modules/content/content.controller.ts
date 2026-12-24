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
import { ContentService } from "./content.service.js";

const scope = "admin or assigned program lead";
@ApiTags("Content")
@Controller()
export class ContentController {
	constructor(
		@Inject(ContentService) private readonly service: ContentService,
	) {}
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
