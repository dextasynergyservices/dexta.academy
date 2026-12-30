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
import { ProgramsService } from "./programs.service.js";
@ApiTags("Catalogue")
@Controller()
export class ProgramsController {
	constructor(
		@Inject(ProgramsService) private readonly service: ProgramsService,
	) {}

	@Get("programs")
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({
		name: "sort",
		enum: c.nameSort.options,
		required: false,
		description:
			"Sort before pagination. Prefix with - for descending. Reset after when changing sort.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({
		name: "status",
		enum: ["active", "archived", "all"],
		required: false,
	})

	@operation(
		"listPrograms",
		"List scoped programs",
		"admin or assigned program lead",
		c.cataloguePage,
		undefined,
		false,
		true,
	)
	listPrograms(@Req() req: Request, @Query() query: unknown) {
		return this.service.list(req, "program", input(c.catalogueQuery, query));
	}
	@Get("programs/:id")
	@operation(
		"getProgram",
		"Read a program",
		"admin or assigned program lead",
		c.catalogueItem,
		undefined,
		true,
		true,
	)
	getProgram(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.get(req, "program", id);
	}
	@Post("programs")
	@operation(
		"createProgram",
		"Create a program",
		"admin",
		c.catalogueItem,
		c.programInput,
	)
	createProgram(@Req() req: Request, @Body() body: unknown) {
		return this.service.create(req, input(c.programInput, body));
	}
	@Patch("programs/:id")
	@operation(
		"editProgram",
		"Edit a program",
		"admin or assigned program lead",
		c.catalogueItem,
		c.programEdit,
		true,
	)
	editProgram(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, "program", id, input(c.programEdit, body));
	}
	@Post("programs/:id/archive")
	@operation(
		"archiveProgram",
		"Archive a program",
		"admin or assigned program lead",
		c.catalogueItem,
		c.archiveInput,
		true,
	)
	archiveProgram(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, "program", id, input(c.archiveInput, body));
	}

	@Get("tracks")
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({
		name: "sort",
		enum: c.nameSort.options,
		required: false,
		description:
			"Sort before pagination. Prefix with - for descending. Reset after when changing sort.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({
		name: "status",
		enum: ["active", "archived", "all"],
		required: false,
	})
	@ApiQuery({ name: "programId", type: String, format: "uuid" })
	@operation(
		"listTracks",
		"List scoped tracks",
		"admin or assigned program lead",
		c.cataloguePage,
		undefined,
		false,
		true,
	)
	listTracks(@Req() req: Request, @Query() query: unknown) {
		return this.service.list(req, "track", input(c.tracksQuery, query));
	}
	@Get("tracks/:id")
	@operation(
		"getTrack",
		"Read a track",
		"admin or assigned program lead",
		c.catalogueItem,
		undefined,
		true,
		true,
	)
	getTrack(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.get(req, "track", id);
	}
	@Post("tracks")
	@operation(
		"createTrack",
		"Create a track",
		"admin or assigned program lead",
		c.catalogueItem,
		c.trackInput,
	)
	createTrack(@Req() req: Request, @Body() body: unknown) {
		return this.service.create(req, input(c.trackInput, body));
	}
	@Patch("tracks/:id")
	@operation(
		"editTrack",
		"Edit a track",
		"admin or assigned program lead",
		c.catalogueItem,
		c.trackEdit,
		true,
	)
	editTrack(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, "track", id, input(c.trackEdit, body));
	}
	@Post("tracks/:id/archive")
	@operation(
		"archiveTrack",
		"Archive a track",
		"admin or assigned program lead",
		c.catalogueItem,
		c.archiveInput,
		true,
	)
	archiveTrack(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.change(req, "track", id, input(c.archiveInput, body));
	}
}
