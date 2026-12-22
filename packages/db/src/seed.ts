import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { connect, seedUsers } from "./index.js";
const url = process.env.DATABASE_DIRECT_URL;
if (
	!url ||
	!["test", "development"].includes(process.env.NODE_ENV ?? "") ||
	!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname) ||
	new URL(url).search ||
	!/^\/dexta(_test)?$/.test(new URL(url).pathname)
)
	throw Error("Seeds require a local dexta development or test database");
const passwordFile = new URL("../.env.seed", import.meta.url);
function fixturePassword() {
	if (process.env.NODE_ENV === "test")
		return randomBytes(24).toString("base64url");
	if (!existsSync(passwordFile)) {
		writeFileSync(
			passwordFile,
			`DEV_SEED_PASSWORD=${randomBytes(24).toString("base64url")}\n`,
			{ flag: "wx", mode: 0o600 },
		);
	}
	const password = readFileSync(passwordFile, "utf8")
		.trim()
		.match(/^DEV_SEED_PASSWORD=([\w-]{32})$/)?.[1];
	if (!password) throw Error("Invalid local fixture password file");
	return password;
}
const password = fixturePassword();
const db = connect(url);
const id = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
try {
	await db.transaction(async (tx) => {
		for (const [i, label] of [
			"Engineering",
			"Product",
			"Graphics",
			"Talent",
			"Platform",
		].entries()) {
			await tx.query(
				"insert into access_scopes(id,label,kind) values($1,$2,$3) on conflict do nothing",
				[
					id(i + 1),
					`Synthetic ${label}`,
					i === 4 ? "platform" : i === 3 ? "talent" : "cohort-track",
				],
			);
		}
		await tx.query(
			"insert into access_scopes(id,label,kind) values($1,'Synthetic Academy','program') on conflict do nothing",
			[id(6)],
		);
		await tx.query(
			"insert into programs(id,code,name,description) values($1,'ACADEMY','Synthetic Academy','Local training fixture') on conflict do nothing",
			[id(6)],
		);
		for (const [index, name] of [
			"Engineering",
			"Product",
			"Graphic Design",
		].entries()) {
			await tx.query(
				"insert into tracks(id,program_id,code,name,description,competencies) values($1,$2,$3,$4,'', '{}') on conflict do nothing",
				[id(20 + index), id(6), ["ENG", "PROD", "GD"][index], name],
			);
		}
		for (const { id: user, role, email } of seedUsers) {
			await tx.query(
				'insert into "user"(id,name,email,email_verified) values($1,$2,$3,true) on conflict (id) do nothing',
				[user, `Synthetic ${role}`, email],
			);
			const fixture = await tx.query(
				'select 1 from "user" where id=$1 and email=$2 and email_verified for update',
				[user, email],
			);
			if (!fixture.rowCount) throw Error("Unexpected fixture owner");
			const existing = await tx.query(
				"select 1 from account where user_id=$1 and provider_id='credential'",
				[user],
			);
			if (!existing.rowCount)
				await tx.query(
					"insert into account(account_id,provider_id,user_id,password,updated_at) values($1,'credential',$2,$3,now())",
					[user, user, await hashPassword(password)],
				);
			await tx.query(
				"insert into profiles(user_id,timezone,device_ready,policy_version) values($1,'Africa/Lagos',true,'fixture') on conflict do nothing",
				[user],
			);
			for (const scope of role === "lead"
				? [1, 2, 3, 6]
				: role === "mentor"
					? [1, 6]
					: [role === "admin" ? 5 : role === "talent" ? 4 : 1]) {
				await tx.query(
					"insert into role_grants(user_id,role,scope_id) values($1,$2,$3) on conflict do nothing",
					[user, role, id(scope)],
				);
			}
		}
	});
	console.log("Synthetic scopes and grants seeded");
	if (process.env.NODE_ENV === "development")
		console.log(
			"Initial local password stored in packages/db/.env.seed. Existing passwords are preserved.",
		);
} finally {
	await db.pool.end();
}
