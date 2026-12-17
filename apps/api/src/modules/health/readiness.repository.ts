import {
	Injectable,
	type OnApplicationBootstrap,
	type OnModuleDestroy,
} from "@nestjs/common";

@Injectable()
export class ReadinessRepository
	implements OnApplicationBootstrap, OnModuleDestroy
{
	private started = false;

	onApplicationBootstrap() {
		this.started = true;
	}

	onModuleDestroy() {
		this.started = false;
	}

	isReady() {
		return this.started;
	}
}
