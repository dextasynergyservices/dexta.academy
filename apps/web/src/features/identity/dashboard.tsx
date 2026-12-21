import { usePrompt } from "@/components/ui/prompt";
import { Directory, ScopePicker, type Scope } from "./directory";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { auth, checked, type Member } from "./client";
import { Preferences } from "../shell/preferences";
import { address, pages, type Page, type Role } from "../shell/navigation";
import { PrivateFiles } from "./files";
import { roleName } from "@dexta/pkg-contracts";
type Row = {
	valid: boolean;
	email: string;
	scope: string;
	role: string;
	line: number;
	key: string;
	id?: string;
};
function Management({ admin, self }: { admin: boolean; self: string }) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const { ask, prompt } = usePrompt();
	const [version, bump] = useState(0);
	const [scopes, loadScopes] = useState<Scope[]>([]);
	const [rows, show] = useState<Row[]>([]);
	const [status, set] = useState("");
	const [busy, work] = useState(false);
	const [action, select] = useState("grant");
	async function run(fn: () => Promise<void>) {
		work(true);
		set("");
		try {
			await fn();
			bump((n) => n + 1);
			set(t("success"));
		} catch {
			set(t("failure"));
		} finally {
			work(false);
		}
	}
	return (
		<section className="panel flow identity">
			{prompt}
			<h2>{t("csv")}</h2>
			<Directory
				admin={admin}
				self={self}
				version={version}
				onScopes={loadScopes}
				refresh={() => bump((n) => n + 1)}
			/>
			<form
				className="flow"
				onSubmit={(e) => {
					e.preventDefault();
					const csv = String(new FormData(e.currentTarget).get("csv"));
					void run(async () => {
						const { rows } = checked(
							await api.POST("/api/v1/invitations/preview", { body: { csv } }),
						);
						show(rows.map((r) => ({ ...r, key: crypto.randomUUID() })));
					});
				}}
			>
				<label>
					{t("format")}
					<textarea
						name="csv"
						required
						rows={4}
						defaultValue={"email,role,scope\n"}
						onChange={() => show([])}
					/>
				</label>
				<button className="action" disabled={busy} type="submit">
					{t("preview")}
				</button>
			</form>
			{rows.map((r) => (
				<p key={r.key}>
					{r.line} · {r.email} · {r.role} ·{" "}
					{r.id ?? t(r.valid ? "ready" : "bad")}
				</p>
			))}
			{rows.some((r) => r.valid && !r.id) && (
				<button
					type="button"
					disabled={busy}
					className="action"
					onClick={async () => {
						if (!(await ask(t("confirmBulk")))) return;
						await run(async () => {
							for (const row of rows.filter((r) => r.valid && !r.id)) {
								const { id } = checked(
									await api.POST("/api/v1/invitations", {
										body: {
											role: roleName.parse(row.role),
											scope: row.scope,
											email: row.email,
											idempotencyKey: row.key,
										},
									}),
								);
								show((current) =>
									current.map((r) => (row.key === r.key ? { ...r, id } : r)),
								);
							}
						});
					}}
				>
					{t("send")}
				</button>
			)}
			<form
				className="flow"
				onSubmit={async (e) => {
					e.preventDefault();
					const params = {
						path: { id: String(new FormData(e.currentTarget).get("id")) },
					};
					const resend =
						(e.nativeEvent as SubmitEvent).submitter?.id === "resend";
					if (
						await ask(
							t(resend ? "confirmResend" : "confirmRevoke", {
								email: params.path.id,
							}),
						)
					)
						void run(async () => {
							checked(
								resend
									? await api.POST("/api/v1/invitations/{id}/resend", {
											params,
										})
									: await api.POST("/api/v1/invitations/{id}/revoke", {
											params,
										}),
							);
						});
				}}
			>
				<label>
					{t("inviteId")}
					<input required name="id" />
				</label>
				<div className="controls">
					<button disabled={busy} type="submit" id="resend">
						{t("resend")}
					</button>
					<button disabled={busy} type="submit">
						{t("cancel")}
					</button>
				</div>
			</form>
			{admin && (
				<form
					className="flow"
					onSubmit={async (e) => {
						e.preventDefault();
						const data = new FormData(e.currentTarget);
						const id = String(data.get("id"));
						const reason = String(data.get("reason"));
						if (
							await ask(
								`${t(action === "grant" ? "grant" : action === "remove" ? "remove" : "suspend")} · ${id} · ${reason}?`,
							)
						)
							void run(async () => {
								if (action === "grant")
									checked(
										await api.POST("/api/v1/roles/grants", {
											body: {
												userId: id,
												reason,
												role: roleName.parse(data.get("role")),
												scope: String(data.get("scope")),
											},
										}),
									);
								else if (action === "remove")
									checked(
										await api.POST("/api/v1/roles/grants/{id}/revoke", {
											params: { path: { id } },
											body: { reason },
										}),
									);
								else
									checked(
										await api.POST("/api/v1/members/{id}/suspend", {
											params: { path: { id } },
											body: { reason },
										}),
									);
							});
					}}
				>
					<label>
						{s("access")}
						<select value={action} onChange={(e) => select(e.target.value)}>
							{(["grant", "remove", "suspend"] as const).map((a) => (
								<option key={a} value={a}>
									{t(a)}
								</option>
							))}
						</select>
					</label>
					<label>
						{t(action === "remove" ? "grantId" : "target")}
						<input name="id" required />
					</label>
					{action === "grant" && <ScopePicker scopes={scopes} />}
					<label>
						{t("reason")}
						<input name="reason" required minLength={3} />
					</label>
					<button className="action" disabled={busy} type="submit">
						{t("confirm")}
					</button>
				</form>
			)}
			<output>{status}</output>
		</section>
	);
}
export default function Dashboard({
	member,
	role,
	page,
}: {
	member: Member;
	role: Role;
	page: Page;
}) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const grants = member.grants.filter((g) => g.role === role);
	const [selected, choose] = useState(
		() =>
			new URLSearchParams(location.hash.slice(1)).get("scope") ??
			grants[0].scope,
	);
	const scope =
		grants.find((g) => g.scope === selected)?.scope ?? grants[0].scope;
	const [notice, set] = useState("");
	const profile = page === "settings" || page === "profile";
	return (
		<div className="flow identity">
			<h1>{s(page)}</h1>
			{!profile &&
				!(
					(role === "lead" && page === "cohorts") ||
					(role === "admin" && ["access", "reviews"].includes(page)) ||
					(role === "learner" && page === "projects")
				) && <p>{t("unavailable")}</p>}
			<section className="panel flow">
				<div className="row">
					<span className="account-avatar" aria-hidden="true">
						{member.name
							.split(/\s+/)
							.slice(0, 2)
							.map((word) => word.charAt(0))
							.join("")
							.toUpperCase()}
					</span>
					<div>
						<strong>{member.name}</strong>
						<p>{member.email}</p>
					</div>
				</div>
				<div className="controls">
					{member.grants.map((g) => (
						<a
							className="under"
							aria-current={
								g.role === role && g.scope === scope ? "true" : undefined
							}
							key={g.id}
							href={`${address(g.role, pages(g.role)[0])}#scope=${g.scope}`}
							onClick={(e) => {
								if (g.role === role) {
									e.preventDefault();
									choose(g.scope);
								}
							}}
						>
							{s(g.role)} · {g.label}
						</a>
					))}
				</div>
				<label>
					{t("scope")}
					<select value={scope} onChange={(e) => choose(e.target.value)}>
						{grants.map((g) => (
							<option value={g.scope} key={g.id}>
								{g.label}
							</option>
						))}
					</select>
				</label>
				{(role === "admin" || role === "lead") && <code>{scope}</code>}
			</section>
			{profile && (
				<section className="panel flow">
					<Preferences member={member} />
					<form
						className="flow"
						onSubmit={(e) => {
							e.preventDefault();
							const timezone = String(
								new FormData(e.currentTarget).get("timezone"),
							);
							void api
								.PATCH("/api/v1/me", { body: { timezone, locale: "en" } })
								.then(checked)
								.then(() => {
									window.dispatchEvent(new Event("academy-session"));
									set(t("success"));
								})
								.catch(() => set(t("failure")));
						}}
					>
						<label>
							{t("zone")}
							<input required name="timezone" defaultValue={member.timezone} />
						</label>
						<button type="submit" className="action">
							{t("save")}
						</button>
					</form>
					<button
						type="button"
						onClick={() =>
							auth("revoke-other-sessions")
								.then(() => set(t("success")))
								.catch(() => set(t("failure")))
						}
					>
						{t("revoke")}
					</button>
					<output>{notice}</output>
				</section>
			)}
			{((role === "lead" && page === "cohorts") ||
				(role === "admin" && page === "access")) && (
				<Management self={member.id} admin={role === "admin"} />
			)}
			{((role === "learner" && page === "projects") ||
				(role === "admin" && page === "reviews")) && (
				<PrivateFiles key={scope} admin={role === "admin"} scope={scope} />
			)}
		</div>
	);
}
