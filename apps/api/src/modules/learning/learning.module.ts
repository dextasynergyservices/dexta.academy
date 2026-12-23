import { Module } from "@nestjs/common";
import { FilesModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { LearningController } from "./learning.controller.js";
import { LearningService } from "./learning.service.js";
@Module({
	imports: [IdentityModule, FilesModule],
	providers: [LearningService],
	exports: [LearningService],
	controllers: [LearningController],
})
export class LearningModule {}
export { LearningService };
