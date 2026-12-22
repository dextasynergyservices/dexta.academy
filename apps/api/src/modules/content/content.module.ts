import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { ContentService } from "./content.service.js";
import { ContentController } from "./content.controller.js";
import { MigrationController } from "./migration.controller.js";
import { MigrationService } from "./migration.service.js";
@Module({
	imports: [IdentityModule],
	controllers: [ContentController, MigrationController],
	providers: [ContentService, MigrationService],
})
export class ContentModule {}
