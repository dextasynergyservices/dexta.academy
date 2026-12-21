import {
	Inject,
	Injectable,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ReadinessRepository } from "./readiness.repository.js";
import { DatabaseService } from "../../database.js";
import type { ProbeResult } from "@dexta/pkg-contracts";
@Injectable()
export class HealthService {
	constructor(
		@Inject(ReadinessRepository)
		private readonly repository: ReadinessRepository,
		@Inject(DatabaseService) private readonly storage: DatabaseService,
	) {}
	async readiness(): Promise<ProbeResult> {
		if (!this.repository.isReady()) throw new ServiceUnavailableException();
		try {
			await this.storage.db.pool.query("select 1 from profiles limit 0");
		} catch {
			throw new ServiceUnavailableException();
		}
		return { status: "ready" };
	}
}
