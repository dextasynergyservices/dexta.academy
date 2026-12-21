import {
	ForbiddenException,
	Injectable,
	ServiceUnavailableException,
} from "@nestjs/common";
import { origin } from "../../auth.js";
@Injectable()
export class Turnstile {
	async check(response: unknown, action: string) {
		const secret = process.env.TURNSTILE_SECRET_KEY;
		if (!secret) throw new ServiceUnavailableException();
		if (typeof response !== "string" || !response || response.length > 2048)
			throw new ForbiddenException();
		const r = await fetch(
			"https://challenges.cloudflare.com/turnstile/v0/siteverify",
			{
				method: "POST",
				body: new URLSearchParams({ secret, response }),
				signal: AbortSignal.timeout(5000),
			},
		).catch(() => null);
		if (!r?.ok) throw new ServiceUnavailableException();
		const result = await r.json().catch(() => null);
		if (
			result?.success !== true ||
			result.hostname !== new URL(origin()).hostname ||
			result.action !== action
		)
			throw new ForbiddenException();
	}
}
