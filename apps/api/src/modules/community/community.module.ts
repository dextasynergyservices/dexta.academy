import * as c from "@dexta/pkg-contracts";
import {
	Body,
	Controller,
	Get,
	Inject,
	Module,
	Param,
	Post,
	Query,
	Req,
} from "@nestjs/common";
import { ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { input, operation } from "../../operation.js";
import { FilesModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { LearningModule } from "../learning/learning.module.js";
import { Channels } from "./channels.js";
import { DiscussionsController } from "./discussions.controller.js";
import { Discussions } from "./discussions.js";
import { ChatGateway } from "./gateway.js";
import { Messages } from "./messages.js";
import { Moderation } from "./moderation.js";
import { Sharing } from "./sharing.js";

const scope = "active learner or assigned staff with current channel access";
const room = () =>
	ApiParam({
		name: "id",
		type: String,
		description: "Scoped channel ID returned by listChannels",
	});
@ApiTags("Community")
@Controller("channels")
class CommunityController {
	constructor(
		@Inject(Channels) private readonly access: Channels,
		@Inject(Messages) private readonly messages: Messages,
		@Inject(ChatGateway) private readonly gateway: ChatGateway,
	) {}
	@Get()
	@ApiQuery({ name: "scope", type: String, format: "uuid", required: false })
	@operation(
		"listChannels",
		"List permitted channels, or unlocked curriculum rooms for a track scope",
		scope,
		c.channels,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query("scope") track?: string) {
		return this.access.list(req, input(z.uuid().optional(), track));
	}
	@Get(":id/messages")
	@room()
	@ApiQuery({
		name: "q",
		type: String,
		required: false,
		description: "Literal message text, up to 100 characters",
	})
	@ApiQuery({
		name: "pins",
		enum: ["true"],
		required: false,
		description: "Only your pinned messages",
	})
	@ApiQuery({ name: "message", type: String, format: "uuid", required: false })
	@ApiQuery({ name: "cursor", type: String, required: false })
	@ApiQuery({ name: "direction", enum: ["before", "after"], required: false })
	@operation(
		"messageHistory",
		"Read 40 messages before or after an exclusive cursor in ascending order",
		scope,
		c.chatPage,
		undefined,
		false,
		true,
	)
	history(
		@Req() req: Request,
		@Param("id") id: string,
		@Query() query: unknown,
	) {
		return this.messages.history(
			req,
			input(c.channelId, id),
			input(c.chatQuery, query),
		);
	}
	@Post(":id/message-actions")
	@room()
	@operation(
		"setMessageAction",
		"Set or clear a personal pin or one emoji reaction on a visible message. Repeating the same state is idempotent. Reactions require write permission and broadcast counts only.",
		scope,
		c.chatMessage,
		c.messageAction,
	)
	async action(
		@Req() req: Request,
		@Param("id") id: string,
		@Body() body: unknown,
	) {
		const change = input(c.messageAction, body);
		const message = await this.messages.action(
			req,
			input(c.channelId, id),
			change,
		);
		if (change.kind === "reaction") this.gateway.reactions(message);
		return message;
	}
	@Post(":id/messages")
	@room()
	@operation(
		"sendMessage",
		"Persist text once per author, channel and clientMessageId then broadcast. Up to 30 messages per minute",
		scope,
		c.chatMessage,
		c.sendChat,
	)
	async create(
		@Req() req: Request,
		@Param("id") id: string,
		@Body() body: unknown,
	) {
		const { created, message } = await this.messages.send(
			req,
			input(c.channelId, id),
			input(c.sendChat, body),
		);
		if (created) this.gateway.broadcast(message);
		return message;
	}
	@Post(":id/read-markers")
	@room()
	@operation(
		"markChannel",
		"Advance own read position monotonically and optionally mute this channel",
		scope,
		c.updatedMarker,
		c.readMarker,
	)
	mark(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
		return this.messages.mark(
			req,
			input(c.channelId, id),
			input(c.readMarker, body),
		);
	}
}
@Module({
	imports: [IdentityModule, LearningModule, FilesModule],
	providers: [
		Channels,
		Messages,
		ChatGateway,
		Discussions,
		Moderation,
		Sharing,
	],
	exports: [Channels],
	controllers: [CommunityController, DiscussionsController],
})
export class CommunityModule {}
export { ChatGateway, CommunityAdapter } from "./gateway.js";
export { Channels };
