import {
	Module,
	Controller,
	Get,
	Post,
	Inject,
	Req,
	Param,
	Body,
	ParseUUIDPipe,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import {
	learnerWorkshops,
	workshopChange,
	workshopList,
} from "@dexta/pkg-contracts";
import { input, operation } from "../../operation.js";
import { IdentityModule } from "../identity/identity.module.js";
import { WorkshopsService } from "./workshops.service.js";
import { AttendanceController, AttendanceService } from "./attendance.js";

@ApiTags("Workshops")
@Controller("workshops")
class WorkshopsController {
	constructor(
		@Inject(WorkshopsService) private readonly service: WorkshopsService,
	) {}
	@Get(":id/itinerary")
	@operation(
		"learnerWorkshopItinerary",
		"Read the published agendas and calendar details for an active enrollment, excluding cancelled workshops and staff-only data",
		"active enrolled learner",
		learnerWorkshops,
		undefined,
		true,
		true,
	)
	itinerary(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.itinerary(req, id);
	}
	@Get(":id")
	@operation(
		"workshopCalendar",
		"List planned days and confirmed or cancelled workshops by cohort track in WAT",
		"administrator, assigned lead or assigned mentor",
		workshopList,
		undefined,
		true,
		true,
	)
	list(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.calendar(req, id);
	}
	@Post(":id")
	@operation(
		"scheduleWorkshop",
		"Schedule, revise or cancel a workshop for the selected cohort tracks. Use a unique session ID and expected revision. Overlap or stale writes return 409. Affected learners are notified.",
		"administrator or lead managing all targeted tracks",
		workshopList,
		workshopChange,
		true,
	)
	save(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() data: unknown,
	) {
		return this.service.calendar(req, id, input(workshopChange, data));
	}
}
@Module({
	imports: [IdentityModule],
	providers: [WorkshopsService, AttendanceService],
	controllers: [WorkshopsController, AttendanceController],
})
export class WorkshopsModule {}
