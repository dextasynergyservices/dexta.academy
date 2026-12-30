import { roleName } from "@dexta/pkg-contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { UserPlus } from "lucide-react";
import { lazy, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrompt } from "@/components/ui/prompt";
import { api } from "@/lib/api";
import { Oversight } from "../assessments/queue";
import { TalentPool } from "../assessments/talent";
import { WorkspaceFeatures } from "../identity/features";
import { Delivery } from "../shell/delivery";
import type { Page, Role } from "../shell/navigation";
import { AdminQueue, Overview, Pending } from "../shell/overview";
import { ScopePicker as FileScopePicker } from "../shell/track-picker";
import { checked, type Member } from "./client";
import { Directory, type Scope, ScopePicker } from "./directory";
import { PrivateFiles } from "./files";
import { BulkInvite, InviteDialog } from "./invite-dialog";
import { type Person, PersonPicker } from "./person-picker";
import { ProfileSettings } from "./profile";

const Learning = lazy(() => import("../learning/pathway"));
const Teams = lazy(() => import("../teams/workspace"));
const Defence = lazy(() => import("../teams/defence"));

export function Management({ admin, self }: { admin: boolean; self: string }) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const { ask, prompt } = usePrompt();
	const [version, bump] = useState(0);
	const [scopes, loadScopes] = useState<Scope[]>([]);

	const [status, set] = useState("");
	const [busy, work] = useState(false);
	const [invite, setInvite] = useState(false);
	const requested = useLocation({ select: (l) => l.hash === "invite" });
	const navigate = useNavigate();
	const [person, pickPerson] = useState<Person>();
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
						<UserPlus size={17} />
						{s("inviteUser")}
					</button>
				</div>
			) : (
				<h2>{t("csv")}</h2>
			)}
			{admin && (invite || requested) && (
				<InviteDialog
					scopes={scopes}
					self={self}
					close={() => {
						setInvite(false);
						if (requested) void navigate({ to: ".", hash: "", replace: true });
					}}
				/>
			)}
			{admin && (
				<div className="people-management">
					<PersonPicker
						key={version}
						admin
						person={person}
						disabled={busy}
						onPick={(value) => {
							pickPerson(value);
							select("grant");
							set("");
						}}
					/>
					{person && (
						<form
							className="people-actions flow"
							key={person.id}
							onSubmit={async (e) => {
								e.preventDefault();
								const data = new FormData(e.currentTarget);
								const reason = String(data.get("reason")).trim();
								const scope = String(data.get("scope"));
								const role =
									action === "grant"
										? roleName.parse(data.get("role"))
										: undefined;
								if (reason.length < 3) {
									set(t("reasonRequired"));
									return;
								}
								const label = scopes.find((x) => x.id === scope)?.label;
								if (
									!(await ask(
										role
											? t("grantPerson", {
													name: person.name,
													email: person.email,
													role: s(role),
													scope: label,
													reason,
												})
											: t("suspendPerson", { email: person.email, reason }),
									))
								)
									return;
								await run(async () => {
									if (role)
										checked(
											await api.POST("/api/v1/roles/grants", {
												body: { userId: person.id, scope, reason, role },
											}),
										);
									else
										checked(
											await api.POST("/api/v1/members/{id}/suspend", {
												params: { path: { id: person.id } },
												body: { reason },
											}),
										);
									pickPerson(undefined);
									select("grant");
								});
							}}
						>
							<label>
								{s("access")}
								<select
									value={action}
									onChange={(e) => select(e.target.value)}
									disabled={busy}
								>
									<option value="grant">{t("grant")}</option>
									<option value="suspend">{t("suspend")}</option>
								</select>
							</label>
							{action === "grant" && <ScopePicker scopes={scopes} />}
							<label>
								{t("reason")}
								<input required minLength={3} maxLength={200} name="reason" />
							</label>
							<button
								className="action"
								type="submit"
								disabled={busy}
								aria-busy={busy}
								data-intent={action === "suspend" ? "danger" : undefined}
							>
								{t(action === "grant" ? "grant" : "suspend")}
							</button>
						</form>
					)}
				</div>
			)}
			{status && <output aria-live="polite">{status}</output>}
			<Directory
				key={person?.id ?? "all"}
				member={person?.id}
				admin={admin}
				self={self}
				version={version}
				onScopes={loadScopes}
				refresh={() => {
					pickPerson(undefined);
					bump((n) => n + 1);
				}}
			/>
			{!admin && (
				<details className="people-import">
					<summary>{t("bulkInvite")}</summary>
					<BulkInvite scopes={scopes} refresh={() => bump((n) => n + 1)} />
				</details>
			)}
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
	const { talent } = useContext(WorkspaceFeatures);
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
				{talent ? (
					<TalentPool page={page} key={member.id + page} />
				) : page === "candidates" ? (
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
						<FileScopePicker
							label={t("scope")}
							options={grants.map((g) => ({ id: g.scope, name: g.label }))}
							value={scope}
							choose={choose}
						/>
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
								<FileScopePicker
									label={t("scope")}
									options={grants.map((g) => ({ id: g.scope, name: g.label }))}
									value={scope}
									choose={choose}
								/>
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
