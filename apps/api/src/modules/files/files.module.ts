import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
	Module,
	Param,
	ParseBoolPipe,
	ParseUUIDPipe,
	Post,
	Query,
	Req,
} from "@nestjs/common";
import { ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { ListParameters, listWindow } from "../../list-window.js";
import { input, operation } from "../../operation.js";
import { IdentityModule } from "../identity/identity.module.js";
import { FilesService } from "./files.service.js";
import { R2 } from "./r2.js";

@ApiTags("Files")
@Controller("files")
class FilesController {
	constructor(@Inject(FilesService) private readonly files: FilesService) {}
	@ListParameters()
	@ApiQuery({ name: "scope", type: String, required: false })
	@ApiQuery({ name: "view", enum: ["review", "own", "ready"], required: false })
	@Get()
	@ApiQuery({
		name: "curriculum",
		type: Boolean,
		required: false,
		description:
			"List own curriculum uploads instead of personal files. Defaults to false. Admin quarantine includes both.",
	})
	@operation(
		"listFiles",
		"List personal files or admin quarantine items",
		"owner or admin",
		c.fileList,
		undefined,
		false,
		true,
	)
	list(
		@Query() query: Record<string, unknown>,
		@Req() req: Request,
		@Query("curriculum", new ParseBoolPipe({ optional: true }))
		curriculum?: boolean,
	) {
		return this.files.list(req, curriculum, {
			...listWindow(query),
			scope: input(z.uuid().optional(), query.scope),
			view: input(z.enum(["review", "own", "ready"]).optional(), query.view),
		});
	}
	@Post("initiate")
	@operation(
		"initiateUpload",
		"Reserve upload quota and obtain a 300 second single-object PUT",
		"learner",
		c.signed,
		c.upload,
	)
	initiate(@Req() req: Request, @Body() body: unknown) {
		return this.files.initiate(req, input(c.upload, body));
	}
	@Post(":id/complete")
	@operation(
		"completeUpload",
		"Check R2 metadata and quarantine the file",
		"owner",
		c.fileStatus,
		undefined,
		true,
	)
	complete(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.files.complete(req, id);
	}
	@Post(":id/review")
	@operation(
		"reviewUpload",
		"Record an independent isolated inspection and digest",
		"admin",
		c.fileStatus,
		c.review,
		true,
	)
	review(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.files.review(req, id, input(c.review, body));
	}
	@Post(":id/attach")
	@operation(
		"attachFile",
		"Retain approved personal file in this scope",
		"owner",
		c.result,
		undefined,
		true,
	)
	attach(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.files.attach(req, id);
	}
	@Post(":id/download-url")
	@operation(
		"downloadFile",
		"Issue a 60 second attachment URL",
		"owner",
		c.signed,
		undefined,
		true,
	)
	download(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.files.download(req, id);
	}
}
@Module({
	imports: [IdentityModule],
	controllers: [FilesController],
	providers: [FilesService, R2],
	exports: [R2, FilesService],
})
export class FilesModule {}
export { FilesService, R2 };
