import { Module } from "@nestjs/common";
import { FilesModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { LearningModule } from "../learning/index.js";
import { ReleasesModule } from "../releases/releases.module.js";
import { AttemptsController } from "./Attempts.controller.js";
import { Attempts } from "./Attempts.js";
import { AuthoringController } from "./Authoring.controller.js";
import { Authoring } from "./Authoring.js";
import { BoardsController } from "./Boards.controller.js";
import { Boards } from "./Boards.js";
import { OutcomesController } from "./outcomes.controller.js";
import { Outcomes } from "./outcomes.js";
import { ProfilesController } from "./Profiles.controller.js";
import { Profiles } from "./Profiles.js";
import { ReviewsController } from "./Reviews.controller.js";
import { Reviews } from "./Reviews.js";
import { Talent } from "./talent.js";
@Module({
	imports: [FilesModule, IdentityModule, ReleasesModule, LearningModule],
	controllers: [
		OutcomesController,
		AuthoringController,
		AttemptsController,
		ReviewsController,
		ProfilesController,
		BoardsController,
	],
	providers: [Authoring, Attempts, Reviews, Profiles, Boards, Outcomes, Talent],
})
export class AssessmentsModule {}
