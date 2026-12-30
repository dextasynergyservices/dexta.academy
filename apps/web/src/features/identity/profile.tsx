import { workspaceActivity } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { BookOpen, Briefcase, Clock3, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { issue } from "@/lib/feedback";
import { address, pages, type Role } from "../shell/navigation";
import { Preferences } from "../shell/preferences";
import { auth, checked, type Member } from "./client";
import "./profile.css";

const events = {
	"team.created": "teamCreated",
	"team.roster": "teamRoster",
	"publish-content": "contentPublished",
	"retire-content": "contentRetired",
	"project.publish": "projectPublished",
	"project.retire": "projectRetired",
} as const;
function Activity() {
	const { t, i18n } = useTranslation("shell");
	const [items, show] = useState<ReturnType<typeof workspaceActivity.parse>>();
	const [error, fail] = useState(false);
	const [tick, retry] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		if (tick) fail(false);
		api
			.GET("/api/v1/me/activity", { cache: "no-store", signal: ctrl.signal })
			.then((r) => {
				if (!ctrl.signal.aborted) show(workspaceActivity.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [tick]);
	return (
		<section className="pf-block">
			<h2>{t("auditActivity")}</h2>
			<div className="pf-card pf-events">
				{error ? (
					<p role="alert">
						{t("activityError")}{" "}
						<button
							type="button"
							className="under"
							onClick={() => retry((n) => n + 1)}
						>
							{t("tryActivity")}
						</button>
					</p>
				) : !items ? (
					<p role="status">{t("loadingActivity")}</p>
				) : !items.length ? (
					<p>{t("auditEmpty")}</p>
				) : (
					items
						.filter(
							(row, i) =>
								items.findIndex(
									(x) => x.action === row.action && x.at === row.at,
								) === i,
						)
						.map(({ action, at }) => {
							const Icon = action.startsWith("team")
								? Users
								: action.startsWith("project")
									? Briefcase
									: BookOpen;
							return (
								<div className="pf-row" key={at + action}>
									<span className="pf-icon">
										<Icon size={18} />
									</span>
									<div>
										<strong>{t(events[action])}</strong>
										<small>
											<Clock3 size={13} />
											{new Date(at).toLocaleString(i18n.language, {
												timeZone: "Africa/Lagos",
												dateStyle: "medium",
												timeStyle: "short",
											})}{" "}
											WAT
										</small>
									</div>
								</div>
							);
						})
				)}
			</div>
		</section>
	);
}
export function ProfileSettings({
	member,
	role,
	scope,
	choose,
}: {
	member: Member;
	role: Role;
	scope: string;
	choose: (id: string) => void;
}) {
	const { t } = useTranslation("shell");
	const { t: m } = useTranslation("identity");
	const { t: common } = useTranslation();
	const [notice, set] = useState("");
	const [busy, wait] = useState(false);
	const learner = role === "learner";
	const management = role === "admin" || role === "lead";
	const current = member.grants.find(
		(g) => g.scope === scope && g.role === role,
	);
	const access = (
		<details className="pf-extra">
			<summary>{t("myAccess")}</summary>
			{member.grants.map((g) => (
				<a
					key={g.id}
					aria-current={
						g.scope === scope && role === g.role ? "true" : undefined
					}
					href={`${address(g.role, pages(g.role)[0])}#scope=${g.scope}`}
					onClick={(e) => {
						if (g.role === role) {
							e.preventDefault();
							choose(g.scope);
						}
					}}
				>
					{t(g.role)} · {g.label}
				</a>
			))}
			<small>{member.email}</small>
			<button
				type="button"
				className="under"
				onClick={() =>
					auth("revoke-other-sessions")
						.then(() => set(m("success")))
						.catch((e) => set(common(issue(e, true))))
				}
			>
				{m("revoke")}
			</button>
		</details>
	);
	const account = (
		<section className="pf-block">
			<h2>{t("accountTitle")}</h2>
			<div className="pf-card account-summary">
				<div className="pf-row">
					<span className="pf-avatar">{initials(member.name)}</span>
					<div>
						<strong>{member.name}</strong>
						<small>
							{t(role)} · {current?.label}
						</small>
					</div>
				</div>
				<p className="pf-note">{t("grantHelp")}</p>
				{access}
			</div>
		</section>
	);
	const zone = (
		<form
			className="pf-zone"
			onSubmit={async (e) => {
				e.preventDefault();
				const timezone = String(new FormData(e.currentTarget).get("timezone"));
				wait(true);
				set("");
				try {
					checked(
						await api.PATCH("/api/v1/me", { body: { timezone, locale: "en" } }),
					);
					window.dispatchEvent(new Event("academy-session"));
					set(m("success"));
				} catch (e) {
					set(common(issue(e, true)));
				} finally {
					wait(false);
				}
			}}
		>
			<label>
				{m("zone")}
				<input required name="timezone" defaultValue={member.timezone} />
			</label>
			<button type="submit" disabled={busy} className="action">
				{t("savePrefs")}
			</button>
		</form>
	);
	const settings = (
		<section className="pf-block profile-settings">
			<h2>
				{management
					? t("workspaceSettings")
					: learner
						? common("preferences")
						: t("appearance")}
			</h2>
			<div className="pf-card">
				{management && (
					<label>
						{t("academyName")}
						<input value="DEXTA Academy" readOnly />
					</label>
				)}
				<Preferences
					member={member}
					presentation={
						management ? "workspace" : learner ? "learner" : "personal"
					}
				/>
				{management && zone}
				<details className="pf-extra">
					<summary>{t("morePrefs")}</summary>
					<Preferences member={member} hideHeading presentation="advanced" />
					{!management && zone}
				</details>
				{learner && access}
				{notice && <output>{notice}</output>}
			</div>
		</section>
	);
	if (learner) return settings;
	return (
		<div className="pf-grid">
			<div>{settings}</div>
			<div className="pf-side">
				{role === "admin" && (
					<nav className="academy-links" aria-label={t("settingsAudit")}>
						<Link to={address("admin", "policies")}>{t("policies")}</Link>
						<Link to={address("admin", "access")}>{t("access")}</Link>
						<Link to={address("admin", "audit")}>{t("audit")}</Link>
					</nav>
				)}
				{management && <Activity />}
				{account}
			</div>
		</div>
	);
}
export function initials(name: string) {
	return name
		.trim()
		.split(/\s+/)
		.slice(0, 2)
		.map((w) => w[0])
		.join("")
		.toUpperCase();
}
