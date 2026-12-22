import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { ProgramsService } from "./programs.service.js";
import { ProgramsController } from "./programs.controller.js";
@Module({
	imports: [IdentityModule],
	providers: [ProgramsService],
	controllers: [ProgramsController],
})
export class ProgramsModule {}
