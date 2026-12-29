import { randomUUID } from "node:crypto";
import { connect, type Transaction } from "@dexta/pkg-db";
import { z } from "zod";
import { hash, record, token } from "./database.js";
import { enqueue } from "./modules/mail/mail.module.js";

export async function firstAdmin(
	tx: Transaction,
	email: string,
	origin: string,
) {
	await tx.query("select pg_advisory_xact_lock(hashtext('dexta.first-admin'))");
	const exists = await tx.query(
		`select 1 from role_grants where role='admin' union all select 1 from invitations where role='admin' and (accepted_at is not null or (revoked_at is null and expires_at>now())) union all select 1 from "user" where lower(email)=$1`,
		[email],
	);
	if (exists.rowCount) throw new Error("Bootstrap unavailable");
	const actor = (
		await tx.query(
			`insert into "user"(name,email,updated_at) values('Academy setup',$1,now()) returning id`,
			[`${randomUUID()}@bootstrap.invalid`],
		)
	).rows[0].id;
	const scope =
		(
			await tx.query(
				"select id from access_scopes where kind='platform' and active order by id limit 1",
			)
		).rows[0]?.id ??
		(
			await tx.query(
				"insert into access_scopes(kind,label) values('platform','DEXTA Academy') returning id",
			)
		).rows[0].id;
	await tx.query(
		"update invitations set revoked_at=now() where role='admin' and expires_at<=now() and revoked_at is null and accepted_at is null",
	);
	await tx.query(
		"insert into access_scopes(kind,label) select 'talent','Talent review' where not exists(select 1 from access_scopes where kind='talent')",
	);
	const raw = token();
	const invite = (
		await tx.query(
			"insert into invitations(email,role,scope_id,token_hash,expires_at,created_by) values($1,'admin',$2,$3,now()+interval '48 hours',$4) returning id",
			[email, scope, hash(raw), actor],
		)
	).rows[0];
	await enqueue(
		tx,
		"invite",
		email,
		`${origin}/invite#token=${raw}`,
		hash(raw),
	);
	await record(
		tx,
		actor,
		scope,
		randomUUID(),
		"bootstrap.invite",
		invite.id,
		"First administrator invitation",
		{ role: "admin" },
	);
}
export async function bootstrapAdministrator() {
	const env = process.env;
	const email = z.email().parse(env.FIRST_ADMIN_EMAIL).toLowerCase();
	const origin = new URL(env.WEB_ORIGIN ?? "");
	if (
		!env.DATABASE_URL ||
		origin.protocol !== "https:" ||
		origin.origin !== env.WEB_ORIGIN ||
		env.CONFIRM_FIRST_ADMIN !== origin.host ||
		email.endsWith(".invalid")
	)
		throw new Error("Configuration required");
	const db = connect(env.DATABASE_URL);
	try {
		await db.transaction((tx) => firstAdmin(tx, email, origin.origin));
	} finally {
		await db.pool.end();
	}
}
