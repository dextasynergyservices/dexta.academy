import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
	Param,
	ParseUUIDPipe,
	Post,
	Req,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { input, operation } from "../../operation.js";
import { Reviews } from "./Reviews.js";
@ApiTags("Assessments")
@Controller()
export class ReviewsController {
	constructor(@Inject(Reviews) private readonly service: Reviews) {}
	@Get("academic-tracks/:id/rubrics")
	@operation(
		"rubrics",
		"List rubric versions",
		"authorized author",
		c.rubricList,
		undefined,
		true,
		true,
	)
	rubrics(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.rubrics(req, id);
	}
	@Post("rubrics")
	@operation(
		"saveRubric",
		"Save or publish a weighted rubric",
		"authorized author",
		c.result,
		c.rubricVersion,
		false,
		false,
	)
	saveRubric(@Req() req: Request, @Body() body: unknown) {
		return this.service.saveRubric(req, input(c.rubricVersion, body));
	}
	@Post("reviews/queue")
	@operation(
		"queue",
		"Filter assigned work",
		"assigned reviewer or lead",
		c.reviewQueue,
		c.reviewPage,
		false,
		false,
	)
	queue(@Req() req: Request, @Body() body: unknown) {
		return this.service.queue(req, input(c.reviewPage, body));
	}
	@Post("reviews/:id/evidence")
	@operation(
		"evidence",
		"Read immutable evidence in an authorized scope",
		"assigned reviewer or lead",
		c.evidence,
		c.result,
		true,
		false,
	)
	evidence(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.evidence(req, id, input(c.result, body));
	}
	@Post("reviews/:id/assign")
	@operation(
		"assign",
		"Assign an eligible reviewer",
		"lead",
		c.result,
		c.assignReview,
		true,
		false,
	)
	assign(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.assign(req, id, input(c.assignReview, body));
	}
	@Post("reviews/:id/evaluate")
	@operation(
		"evaluate",
		"Save feedback or publish a result revision",
		"assigned reviewer or lead",
		c.result,
		c.reviewWrite,
		true,
		false,
	)
	evaluate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.evaluate(req, id, input(c.reviewWrite, body));
	}
}
