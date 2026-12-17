import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller.js";
import { HealthService } from "./health.service.js";
import { ReadinessRepository } from "./readiness.repository.js";

@Module({
	controllers: [HealthController],
	providers: [HealthService, ReadinessRepository],
})
export class HealthModule {}
