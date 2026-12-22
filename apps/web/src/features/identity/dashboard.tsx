import { roleName } from "@dexta/pkg-contracts";
import { lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrompt } from "@/components/ui/prompt";
import { api } from "@/lib/api";
import { Oversight } from "../assessments/queue";
import { Delivery } from "../shell/delivery";
import { address, type Page, pages, type Role } from "../shell/navigation";
import { AdminQueue, Overview, Pending } from "../shell/overview";
import { Preferences } from "../shell/preferences";
import { auth, checked, type Member } from "./client";
import { Directory, type Scope, ScopePicker } from "./directory";
import { PrivateFiles } from "./files";

const Learning = lazy(() => import("../learning/pathway"));
type Row = {
	valid: boolean;
	email: string;
	scope: string;
	role: string;
	line: number;
	key: string;
	id?: string;
};
export function Management({ admin, self }: { admin: boolean; self: string }) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const { ask, prompt } = usePrompt();
	const [version, bump] = useState(0);
	const [scopes, loadScopes] = useState<Scope[]>([]);
	const [rows, show] = useState<Row[]>([]);
	const [status, set] = useState("");
	const [busy, work] = useState(false);
	const [invite, setInvite] = useState(false);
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
			{admin ? (
				<div className="between">
					<h2>{s("accounts")}</h2>
					<button
						type="button"
						className="action"
						onClick={() => setInvite(true)}
					>
						{s("inviteUser")}
					</button>
				</div>
			) : (
				<h2>{t("csv")}</h2>
			)}
			{admin && invite && (
				<Dialog open onOpenChange={setInvite}>
					<DialogContent>
						<DialogTitle>{s("inviteUser")}</DialogTitle>
						<Directory
							self={self}
							admin
							inviteOnly="staff"
							version={version}
							refresh={() => {
								bump((v) => v + 1);
								setInvite(false);
							}}
						/>
					</DialogContent>
				</Dialog>
			)}
			<Directory
				admin={admin}
				self={self}
				version={version}
				onScopes={loadScopes}
				refresh={() => bump((n) => n + 1)}
			/>
			{admin && <h2>{t("csv")}</h2>}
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
	const [toolsOpen, showTools] = useState(false);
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
	if (role === "mentor" && page === "workshops")
		return <Delivery role={role} full />;
	if (page === "overview") return <Overview name={member.name} role={role} />;
	if (role === "talent" && (page === "candidates" || page === "evidence"))
		return (
			<div className="desk flow">
				<div className="desk-heading flow">
					<span className="meta">
						{s(role)}
						<span className="cat-tag talent-label">{s("restrictedArea")}</span>
					</span>
					<h1>{s(page === "candidates" ? "talentReview" : "evidence")}</h1>
					<p>{s("restrictedIntro")}</p>
				</div>
				<div className="review-notice">{s("separation")}</div>
				{page === "candidates" ? (
					<section className="flow">
						<h2>{s("poolTitle")}</h2>
						<div className="panel">{t("unavailable")}</div>
					</section>
				) : (
					<div className="review-columns">
						{(["academicEvidence", "recommendation"] as const).map((k) => (
							<section key={k} className="flow">
								<h2>{s(k)}</h2>
								<div className="panel">{t("unavailable")}</div>
							</section>
						))}
					</div>
				)}
			</div>
		);
	if (role === "learner" && page === "projects")
		return (
			<div className="flow project-workspace">
				<Learning
					projects
					home={false}
					account={member.id}
					name={member.name}
				/>
				<details className="panel project-files">
					<summary>{s("portfolio")}</summary>
					<div className="flow">
						<label>
							{t("scope")}
							<select value={scope} onChange={(e) => choose(e.target.value)}>
								{grants.map((g) => (
									<option key={g.id} value={g.scope}>
										{g.label}
									</option>
								))}
							</select>
						</label>
						<PrivateFiles key={scope} admin={false} scope={scope} />
					</div>
				</details>
			</div>
		);
	if (role === "admin" && page === "reviews")
		return (
			<div className="desk flow">
				<Oversight />
				<button
					type="button"
					className="jump-link queue-tools"
					onClick={() => showTools(true)}
				>
					{s("reviewTools")}
				</button>
				<Dialog open={toolsOpen} onOpenChange={showTools}>
					<DialogContent>
						<DialogTitle>{s("reviewTools")}</DialogTitle>
						<details>
							<summary>{s("pendingTasks")}</summary>
							<AdminQueue />
						</details>
						<details>
							<summary>{s("fileReviews")}</summary>
							<div className="identity flow">
								<label>
									{t("scope")}
									<select
										value={scope}
										onChange={(e) => choose(e.target.value)}
									>
										{grants.map((g) => (
											<option value={g.scope} key={g.id}>
												{g.label}
											</option>
										))}
									</select>
								</label>
								<PrivateFiles key={scope} admin scope={scope} />
							</div>
						</details>
					</DialogContent>
				</Dialog>
			</div>
		);
	const adminTool = role === "admin" && page === "access";
	return (
		<div
			className={
				profile && (role === "talent" || role === "admin" || role === "lead")
					? "flow identity desk talent-preferences"
					: "flow identity desk"
			}
		>
			<div className="desk-heading flow">
				<span className="meta">{s(role)}</span>
				<h1>
					{s(
						role === "talent"
							? "personalSettings"
							: page === "access"
								? "adminAccess"
								: page === "settings" && (role === "admin" || role === "lead")
									? "settingsAudit"
									: page,
					)}
				</h1>
				{page === "access" && <p>{s("accessIntro")}</p>}
				{role === "talent" && <p>{s("personalIntro")}</p>}
			</div>

			{!profile && !adminTool && <Pending page={page} />}
			{profile && (
				<section className="panel flow">
					{profile && (
						<>
							{role === "talent" && <h2>{s("accountTitle")}</h2>}
							{(role === "admin" || role === "lead") && (
								<>
									<h2>{s("auditActivity")}</h2>
									<p>{t("unavailable")}</p>
									{role === "admin" && (
										<a className="jump-link" href={address(role, "audit")}>
											{s("adminLog")}
										</a>
									)}
								</>
							)}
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
							<h2>{s("myAccess")}</h2>
							<div className="desk-links">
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
						</>
					)}
				</section>
			)}
			{role === "learner" && profile && (
				<Learning profile home={false} account={member.id} name={member.name} />
			)}
			{profile && (
				<section className="panel flow">
					{(role === "admin" || role === "lead") && (
						<h2>{s("workspaceSettings")}</h2>
					)}
					<Preferences
						member={member}
						hideHeading={role === "admin" || role === "lead"}
					/>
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
			{role === "admin" && page === "access" && (
				<Management self={member.id} admin={role === "admin"} />
			)}
		</div>
	);
}
