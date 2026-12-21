import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { IdentityController } from "./identity.controller.js";
import { Turnstile } from "./turnstile.js";
import { SessionService } from "./session.service.js";
import { IdentityService } from "./identity.service.js";
@Module({
	controllers: [AuthController, IdentityController],
	providers: [SessionService, IdentityService, Turnstile],
	exports: [SessionService],
})
export class IdentityModule {}
export {
	SessionService,
	AuthorizationService,
	type Actor,
} from "./session.service.js";
