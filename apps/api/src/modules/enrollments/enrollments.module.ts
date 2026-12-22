import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { EnrollmentsService } from "./enrollments.service.js";
import { EnrollmentsController } from "./enrollments.controller.js";
@Module({
	imports: [IdentityModule],
	providers: [EnrollmentsService],
	controllers: [EnrollmentsController],
})
export class EnrollmentsModule {}
