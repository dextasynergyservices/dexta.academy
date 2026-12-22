import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { ReleasesController } from "./releases.controller.js";
import { ReleasesService } from "./releases.service.js";
@Module({
	imports: [IdentityModule],
	providers: [ReleasesService],
	exports: [ReleasesService],
	controllers: [ReleasesController],
})
export class ReleasesModule {}
export { ReleasesService };
