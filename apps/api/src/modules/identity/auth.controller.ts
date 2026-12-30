import {
	Controller,
	ForbiddenException,
	Inject,
	NotFoundException,
	Param,
	Post,
	Req,
	Res,
	ServiceUnavailableException,
	UnauthorizedException,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle, ThrottlerException } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { origin } from "../../auth.js";
import { passwordLoginMode } from "./local-login.js";
import { SessionService } from "./session.service.js";
import { Turnstile } from "./turnstile.js";

const actions = new Map([
	["sign-in/email", "login"],
	["request-password-reset", "reset"],
	["reset-password", "reset"],
	["send-verification-email", "verify"],
	["verify-email", ""],
	["sign-out", ""],
	["two-factor/enable", ""],
	["two-factor/verify-totp", ""],
	["two-factor/verify-backup-code", ""],
	["revoke-other-sessions", ""],
]);
@ApiExcludeController()
@Controller("api/auth")
@Throttle({
	default: {
		limit: 10,
		ttl: 60000,
		getTracker(req) {
			const { first, second } = req.params;
			const path = second ? `${first}/${second}` : first;
			return `${req.ip}:${actions.has(path) ? path : "unknown"}`;
		},
	},
})
export class AuthController {
	constructor(
		@Inject(SessionService) private readonly sessions: SessionService,
		@Inject(Turnstile) private readonly challenge: Turnstile,
	) {}
	@Post([":first", ":first/:second"])
	async handle(
		@Req() req: Request,
		@Res() res: Response,
		@Param("first") first: string,
		@Param("second") second?: string,
	) {
		const path = second ? `${first}/${second}` : first;
		const action = actions.get(path);
		if (action === undefined || first.includes("/") || second?.includes("/"))
			throw new NotFoundException();
		if (req.headers.origin !== origin() || !req.is("application/json"))
			throw new ForbiddenException();
		const { challenge, ...body } = req.body ?? {};
		const mode =
			action === "login"
				? passwordLoginMode(
						process.env,
						req.socket.remoteAddress,
						req.headers,
						body.email,
					)
				: "challenge";
		if (mode === "reject") throw new UnauthorizedException();
		if (action && mode === "challenge")
			await this.challenge.check(challenge, action);
		const verification = path === "verify-email";
		const url = new URL(
			`/api/auth/${path}`,
			process.env.BETTER_AUTH_URL || "http://localhost:3000",
		);
		if (
			verification &&
			(typeof body.token !== "string" ||
				!body.token ||
				body.token.length > 4096)
		)
			throw new UnauthorizedException();
		if (verification) url.searchParams.set("token", body.token ?? "");
		if (path.startsWith("two-factor/")) body.trustDevice = false;
		if (
			path === "two-factor/enable" &&
			(await this.sessions.current(req)).enabledMfa
		)
			throw new ForbiddenException();
		delete body.callbackURL;
		delete body.redirectTo;
		const request = new Request(url, {
			method: verification ? "GET" : "POST",
			headers: {
				cookie: req.headers.cookie ?? "",
				// Only forward the address resolved by the configured Express proxy policy.
				"x-forwarded-for": req.ip ?? "",
				origin: origin(),
				"content-type": "application/json",
			},
			body: verification ? undefined : JSON.stringify(body),
		});
		const reply = verification
			? await this.sessions.verify(request, body.token)
			: await this.sessions.auth.handler(request);
		res.setHeader("Cache-Control", "no-store");
		if (path === "request-password-reset" || path === "send-verification-email")
			return res.status(202).json({ ok: true });
		if (reply.status === 429) throw new ThrottlerException();
		if (path === "sign-in/email" && reply.status >= 500)
			throw new ServiceUnavailableException();
		if (!reply.ok) {
			if (path === "sign-in/email") {
				const code = (await reply.json().catch(() => null))?.code;
				res.locals.signInFailure =
					code === "INVALID_EMAIL_OR_PASSWORD" || code === "EMAIL_NOT_VERIFIED"
						? code
						: "AUTH_REJECTED";
			}
			throw new UnauthorizedException();
		}
		const cookies = reply.headers.getSetCookie();
		const result = await reply.json().catch(() => ({}));
		if (path.startsWith("two-factor/verify-")) {
			const cookie = cookies.map((c) => c.split(";")[0]).join("; ");
			await this.sessions.prove(cookie);
		}
		if (cookies.length) res.setHeader("Set-Cookie", cookies);
		return res.status(200).json({
			ok: true,
			mfa: !!result.twoFactorRedirect,
			...(path === "two-factor/enable"
				? { totpURI: result.totpURI, backupCodes: result.backupCodes }
				: {}),
		});
	}
}
