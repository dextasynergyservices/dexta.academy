import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { CohortsService } from "./cohorts.service.js";
import { CohortsController } from "./cohorts.controller.js";
@Module({
	imports: [IdentityModule],
	providers: [CohortsService],
	controllers: [CohortsController],
})
export class CohortsModule {}
