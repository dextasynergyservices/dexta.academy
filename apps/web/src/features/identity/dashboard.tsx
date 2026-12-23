import { roleName } from "@dexta/pkg-contracts";
import { lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrompt } from "@/components/ui/prompt";
import { api } from "@/lib/api";
import { Oversight } from "../assessments/queue";
import { Delivery } from "../shell/delivery";
import type { Page, Role } from "../shell/navigation";
import { AdminQueue, Overview, Pending } from "../shell/overview";
import { checked, type Member } from "./client";
import { Directory, type Scope, ScopePicker } from "./directory";
import { PrivateFiles } from "./files";
import { ProfileSettings } from "./profile";

const Learning = lazy(() => import("../learning/pathway"));
const Teams = lazy(() => import("../teams/workspace"));
const Defence = lazy(() => import("../teams/defence"));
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

	const profile = page === "settings" || page === "profile";
	if (page === "defence" && role === "evaluator") return <Defence />;
	if (page === "teams" && ["admin", "lead", "mentor"].includes(role))
		return <Teams mentor={role === "mentor"} />;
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
	if (role === "learner" && page === "teams")
		return (
			<Learning teams home={false} account={member.id} name={member.name} />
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
	if (profile) {
		const management = role === "admin" || role === "lead";
		const settings = (
			<ProfileSettings
				member={member}
				role={role}
				scope={scope}
				choose={choose}
			/>
		);
		return (
			<div className="identity desk profile-page">
				<div className="desk-heading">
					{management && (
						<span className="staff-caption">
							{grants.find((g) => g.scope === scope)?.label} · {s(role)}
						</span>
					)}
					<h1>
						{s(
							role === "learner"
								? "myProfile"
								: management
									? "settingsAudit"
									: "personalSettings",
						)}
					</h1>
					<p>
						{s(
							role === "learner"
								? "profileLead"
								: management
									? "workspaceIntro"
									: "personalIntro",
						)}
					</p>
				</div>
				{role === "learner" ? (
					<Learning
						profile
						home={false}
						account={member.id}
						name={member.name}
						preferences={settings}
					/>
				) : (
					settings
				)}
			</div>
		);
	}
	const adminTool = role === "admin" && page === "access";
	return (
		<div className="flow identity desk">
			<div className="desk-heading flow">
				<span className="meta">{s(role)}</span>
				<h1>{s(adminTool ? "adminAccess" : page)}</h1>
				{adminTool && <p>{s("accessIntro")}</p>}
			</div>
			{adminTool ? (
				<Management self={member.id} admin />
			) : (
				<Pending page={page} />
			)}
		</div>
	);
}
