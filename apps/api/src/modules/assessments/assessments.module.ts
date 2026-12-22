import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { LearningModule } from "../learning/index.js";
import { ReleasesModule } from "../releases/releases.module.js";
import { AttemptsController } from "./Attempts.controller.js";
import { Attempts } from "./Attempts.js";
import { AuthoringController } from "./Authoring.controller.js";
import { Authoring } from "./Authoring.js";
import { BoardsController } from "./Boards.controller.js";
import { Boards } from "./Boards.js";
import { ProfilesController } from "./Profiles.controller.js";
import { Profiles } from "./Profiles.js";
import { ReviewsController } from "./Reviews.controller.js";
import { Reviews } from "./Reviews.js";
@Module({
	imports: [IdentityModule, ReleasesModule, LearningModule],
	controllers: [
		AuthoringController,
		AttemptsController,
		ReviewsController,
		ProfilesController,
		BoardsController,
	],
	providers: [Authoring, Attempts, Reviews, Profiles, Boards],
})
export class AssessmentsModule {}
