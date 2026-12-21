import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { connect, type Transaction } from "@dexta/pkg-db";
import { createHash, randomBytes } from "node:crypto";
export const hash = (value: string) =>
	createHash("sha256").update(value).digest("hex");
export const token = () => randomBytes(32).toString("base64url");
@Injectable()
export class DatabaseService {
	private readonly instance = process.env.DATABASE_URL
		? connect(process.env.DATABASE_URL)
		: undefined;
	get db(): ReturnType<typeof connect> {
		if (!this.instance) throw new ServiceUnavailableException();
		return this.instance;
	}
	async onModuleDestroy() {
		await this.instance?.pool.end();
	}
}
export async function record(
	tx: Transaction,
	actor: string,
	scope: string | null,
	requestId: string,
	action: string,
	target: string,
	reason: string,
	changes: object,
) {
	await tx.query(
		"insert into audit_events(actor_id,scope_id,request_id,action,target_id,reason,changes) values($1,$2,$3,$4,$5,$6,$7)",
		[actor, scope, requestId, action, target, reason, changes],
	);
}
