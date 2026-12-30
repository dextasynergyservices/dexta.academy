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
import { ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { ListParameters, listWindow } from "../../list-window.js";
import { input, operation } from "../../operation.js";
import { Discussions } from "./discussions.js";
import { ChatGateway } from "./gateway.js";
import { Moderation } from "./moderation.js";
import { Sharing } from "./sharing.js";

const scope = "current channel participant",
	moderator =
		"assigned mentor, assigned program lead or administrator, excluding parties";
const room = () =>
	ApiParam({
		name: "id",
		type: String,
		description: "Channel ID returned by listChannels",
	});
@ApiTags("Community")
@Controller()
export class DiscussionsController {
	constructor(
		@Inject(Discussions) private readonly qa: Discussions,
		@Inject(Sharing) private readonly sharing: Sharing,
		@Inject(Moderation) private readonly reports: Moderation,
		@Inject(ChatGateway) private readonly gateway: ChatGateway,
	) {}
	@Get("mentor/questions")
	@operation(
		"mentorQuestionPreview",
		"Oldest unanswered visible learner questions grouped by up to three assigned course or lesson rooms",
		"assigned mentor",
		c.unansweredPreview,
		undefined,
		false,
		false,
	)
	questions(@Req() req: Request) {
		return this.qa.unanswered(req);
	}
	@Get("threads")
	@ApiQuery({ name: "room", type: String })
	@ApiQuery({
		name: "sort",
		enum: ["recent", "answered", "open"],
		required: false,
	})
	@ApiQuery({ name: "thread", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "search", type: String, required: false })
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "before", type: String, format: "uuid", required: false })
	@operation(
		"discussionThreads",
		"Search up to 50 course or lesson threads before an exclusive question ID",
		scope,
		c.discussionPage,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query() query: unknown) {
		return this.qa.list(req, input(c.threadQuery, query));
	}
	@Post("threads")
	@operation(
		"askQuestion",
		"Open a version-pinned question with a unique ID",
		"enrolled learner or assigned mentor",
		c.teamId,
		c.askQuestion,
	)
	ask(@Req() req: Request, @Body() body: unknown) {
		return this.qa.create(req, input(c.askQuestion, body));
	}
	@Get("threads/:id/posts")
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@operation(
		"discussionAnswers",
		"Read up to 50 answers after an exclusive answer ID",
		scope,
		c.answersPage,
		undefined,
		true,
		true,
	)
	answers(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query("after") after?: string,
		@Query("size") size?: string,
	) {
		return this.qa.answers(
			req,
			id,
			input(z.uuid().optional(), after),
			Number(input(z.enum(["10", "20", "50"]).optional(), size) ?? 40),
		);
	}
	@Post("threads/:id/posts")
	@operation(
		"postAnswer",
		"Answer an unresolved question or reply to a visible post in its thread",
		scope,
		c.teamId,
		c.postAnswer,
		true,
	)
	answer(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.qa.create(req, input(c.postAnswer, body), id);
	}
	@Patch("posts/:id")
	@operation(
		"revisePost",
		"Edit or tombstone own post, resolve or reopen own question, or verify another member's answer at the expected revision",
		"post author or assigned mentor for verification",
		c.teamId,
		c.changePost,
		true,
	)
	change(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.qa.change(req, id, input(c.changePost, body));
	}
	@Post("reports")
	@operation(
		"reportContent",
		"Privately report one message or post, suppressing it during review. Duplicate reports return the same ID",
		scope,
		c.teamId,
		c.reportContent,
	)
	async report(@Req() req: Request, @Body() body: unknown) {
		const { id, room } = await this.reports.report(
			req,
			input(c.reportContent, body),
		);
		this.gateway.invalidate(room);
		return { id };
	}
	@ListParameters()
	@Get("reports")
	@operation(
		"moderationQueue",
		"Review scoped reports, pending first, without reporter identity",
		moderator,
		c.reportQueue,
		undefined,
		false,
		true,
	)
	queue(@Query() query: Record<string, unknown>, @Req() req: Request) {
		return this.reports.queue(req, listWindow(query));
	}
	@Post("reports/:id/actions")
	@operation(
		"moderateContent",
		"Record a reasoned visibility or channel restriction decision with revision checks",
		moderator,
		c.teamId,
		c.moderate,
		true,
	)
	async moderate(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		this.gateway.invalidate(
			await this.reports.apply(req, id, input(c.moderate, body)),
		);
		return { id };
	}
	@ListParameters()
	@Get("channels/:id/files")
	@room()
	@operation(
		"chatFiles",
		"List reviewed personal files usable in this room",
		scope,
		c.chatFiles,
		undefined,
		false,
		true,
	)
	files(@Query() query: unknown, @Req() req: Request, @Param("id") id: string) {
		return this.sharing.list(req, input(c.channelId, id), listWindow(query));
	}
	@Post("messages/:id/download")
	@operation(
		"chatDownload",
		"Authorize a short-lived download of the visible message attachment",
		scope,
		c.signed,
		undefined,
		true,
	)
	download(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.sharing.download(req, id);
	}
	@Post("channels/:id/block")
	@room()
	@operation(
		"blockDirect",
		"Block or unblock the current assigned mentor and learner conversation",
		scope,
		c.blockDirect,
		c.blockDirect,
	)
	async block(
		@Req() req: Request,
		@Param("id") id: string,
		@Body() body: unknown,
	) {
		const result = await this.sharing.block(
			req,
			input(c.channelId, id),
			input(c.blockDirect, body).blocked,
		);
		this.gateway.invalidate(id);
		return result;
	}
	@ListParameters()
	@Get("channels/:id/announcements")
	@room()
	@operation(
		"communityAnnouncements",
		"Read shared notices for an authorized cohort track",
		scope,
		c.announcements,
		undefined,
		false,
		true,
	)
	notices(
		@Query() query: unknown,
		@Req() req: Request,
		@Param("id") id: string,
	) {
		return this.sharing.notices(req, input(c.channelId, id), listWindow(query));
	}
}
