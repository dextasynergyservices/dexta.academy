import { Controller, Inject, Post, Body, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import * as c from "@dexta/pkg-contracts";
import { input, operation } from "../../operation.js";
import { MigrationService } from "./migration.service.js";
@ApiTags("Content")
@Controller("migrations")
export class MigrationController {
	constructor(
		@Inject(MigrationService) private readonly service: MigrationService,
	) {}
	@Post("preview")
	@operation(
		"previewMigration",
		"Compare pinned lessons and affected records",
		"assigned program lead",
		c.migrationPreview,
		c.migration,
		false,
		true,
	)
	preview(@Req() req: Request, @Body() body: unknown) {
		return this.service.run(req, input(c.migration, body));
	}
	@Post("commit")
	@operation(
		"commitMigration",
		"Migrate an offering with approved credit mapping",
		"assigned program lead",
		c.ok,
		c.migrationCommit,
	)
	commit(@Req() req: Request, @Body() body: unknown) {
		return this.service.run(req, input(c.migrationCommit, body));
	}
}
