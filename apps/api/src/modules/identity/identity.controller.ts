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
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { input, operation } from "../../operation.js";
import { IdentityService } from "./identity.service.js";
@ApiTags("Identity")
@Controller()
export class IdentityController {
	constructor(
		@Inject(IdentityService) private readonly service: IdentityService,
	) {}
	@Get("access")
	@ApiQuery({ name: "kind", enum: ["invitations", "grants"] })
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "after", type: String, format: "uuid", required: false })
	@operation(
		"listAccess",
		"Read scoped invitations or membership access",
		"admin or scoped lead",
		c.directory,
		undefined,
		false,
		true,
	)
	directory(@Req() req: Request, @Query() query: unknown) {
		return this.service.directory(req, input(c.directoryQuery, query));
	}
	@Get("me")
	@operation(
		"getMe",
		"Read verified identity and effective grants",
		"session",
		c.accountView,
		undefined,
		false,
		true,
	)
	async me(@Req() req: Request) {
		const {
			sessionId: _,
			staffAuthorized: _staffAuthorized,
			...view
		} = await this.service.sessions.current(req);
		return c.accountView.parse(view);
	}
	@Get("me/activity")
	@operation(
		"getWorkspaceActivity",
		"Read the three most recent authorized publication and team changes, without identities or payloads",
		"admin or assigned program lead",
		c.workspaceActivity,
		undefined,
		false,
		true,
	)
	activity(@Req() req: Request) {
		return this.service.activity(req);
	}
	@Patch("me")
	@operation("updateMe", "Set locale and timezone", "session", c.ok, c.settings)
	update(@Req() req: Request, @Body() body: unknown) {
		return this.service.update(req, input(c.settings, body));
	}
	@Post("invitations")
	@operation(
		"inviteMember",
		"Invite a member and queue a single email",
		"admin or scoped lead",
		c.result,
		c.invitation,
	)
	invite(@Req() req: Request, @Body() body: unknown) {
		return this.service.invite(req, input(c.invitation, body));
	}
	@Post("invitations/preview")
	@operation(
		"previewInvites",
		"Validate a CSV of up to 100 invitations",
		"admin or scoped lead",
		c.preview,
		c.csv,
		false,
		true,
	)
	preview(@Req() req: Request, @Body() body: unknown) {
		return this.service.preview(req, input(c.csv, body).csv);
	}
	@Post("invitations/accept")
	@Throttle({ default: { limit: 6, ttl: 60000 } })
	@operation(
		"acceptInvite",
		"Consume a verified email-bound invitation and create membership",
		"invited",
		c.ok,
		c.claim,
	)
	accept(@Req() req: Request, @Body() body: unknown) {
		return this.service.accept(req, input(c.claim, body));
	}
	@Post("invitations/:id/revoke")
	@operation(
		"revokeInvite",
		"Revoke an outstanding invitation",
		"admin or scoped lead",
		c.result,
		undefined,
		true,
	)
	revoke(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.changeInvite(req, id, false);
	}
	@Post("invitations/:id/resend")
	@operation(
		"resendInvite",
		"Rotate an invitation and queue a replacement",
		"admin or scoped lead",
		c.result,
		undefined,
		true,
	)
	resend(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.changeInvite(req, id, true);
	}
	@Post("roles/grants")
	@operation(
		"grantRole",
		"Grant scoped access to a verified member",
		"admin",
		c.result,
		c.change,
	)
	grant(@Req() req: Request, @Body() body: unknown) {
		return this.service.grant(req, input(c.change, body));
	}
	@Post("roles/grants/:id/revoke")
	@operation(
		"revokeRole",
		"Revoke a role grant immediately",
		"admin",
		c.result,
		c.reason,
		true,
	)
	revokeRole(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.restrict(req, id, input(c.reason, body).reason, false);
	}
	@Post("roles/grants/:id/suspend")
	@operation(
		"suspendLearnerAccess",
		"Suspend one learner grant without ending other memberships",
		"assigned program lead",
		c.result,
		c.reason,
		true,
	)
	suspendLearner(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.suspendLearner(req, id, input(c.reason, body).reason);
	}
	@Post("members/:id/suspend")
	@operation(
		"suspendMember",
		"Suspend a member and invalidate sessions",
		"admin",
		c.result,
		c.reason,
		true,
	)
	suspend(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.restrict(req, id, input(c.reason, body).reason, true);
	}
}
