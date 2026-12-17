import {
	Inject,
	Injectable,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ReadinessRepository } from "./readiness.repository.js";
import type { ProbeResult } from "@dexta/pkg-contracts";
@Injectable()
export class HealthService {
	constructor(
		@Inject(ReadinessRepository)
		private readonly repository: ReadinessRepository,
	) {}
	// Phase 2 adds a bounded database check here. Liveness remains independent.
	readiness(): ProbeResult {
		if (!this.repository.isReady()) throw new ServiceUnavailableException();
		return { status: "ready" };
	}
}
