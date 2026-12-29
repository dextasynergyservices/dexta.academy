import { businessPolicy, operatingRules } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { address } from "../shell/navigation";
import "./profile.css";

type Policy = ReturnType<typeof businessPolicy.parse>;
export default function Policies() {
	const { t } = useTranslation("shell");
	const [current, set] = useState<Policy>();
	const [draft, edit] = useState<Policy["rules"]>();
	const [reason, explain] = useState("");
	const [review, preview] = useState(false);
	const [tick, reload] = useState(0);
	const [status, show] = useState<"busy" | "policyError" | "policySaved" | "">(
		"busy",
	);
	const received = useCallback((p: Policy) => {
		set(p);
		edit(p.rules);
		preview(false);
		explain("");
	}, []);
	useEffect(() => {
		let live = true;
		show("busy");
		api
			.GET("/api/v1/business-policies", {
				cache: tick ? "reload" : "no-store",
				signal: AbortSignal.timeout(12000),
			})
			.then((r) => {
				if (live) {
					received(businessPolicy.parse(r.data));
					show("");
				}
			})
			.catch(() => {
				if (live) show("policyError");
			});
		return () => {
			live = false;
		};
	}, [tick, received]);
	const busy = status === "busy";
	const error = status === "policyError" && (
		<div role="alert">
			{t(status)}{" "}
			<button type="button" onClick={() => reload(tick + 1)}>
				{t("policyReload")}
			</button>
		</div>
	);
	if (!current || !draft)
		return (
			<section className="panel flow">
				{error || <output>{t("policyLoad")}</output>}
			</section>
		);
	const fields = [
		"teamMin",
		"teamMax",
		"allowExceptions",
		"missed",
		"failed",
		"inactiveDays",
		"reminderHours",
		"requiredProjects",
	] as const;
	const changed = fields.filter((k) => draft[k] !== current.rules[k]);
	const valid = operatingRules.safeParse(draft).success;
	const label = (v: boolean | number) =>
		typeof v === "boolean" ? t(v ? "policyOn" : "policyOff") : v;
	return (
		<section className="identity desk profile-page business-settings">
			<header className="desk-heading">
				<h1>{t("policies")}</h1>
				<p>
					{t("policyVersion")} {current.revision} · {t("policyNote")}
				</p>
			</header>
			<div className="pf-grid">
				<form
					className="pf-block"
					onSubmit={async (e) => {
						e.preventDefault();
						if (!valid || busy || !changed.length || reason.trim().length < 5)
							return;
						if (!review) {
							preview(true);
							return;
						}
						show("busy");
						try {
							const r = await api.POST("/api/v1/business-policies", {
								body: { revision: current.revision, rules: draft, reason },
								signal: AbortSignal.timeout(12000),
							});
							received(businessPolicy.parse(r.data));
							show("policySaved");
						} catch {
							show("policyError");
						}
					}}
				>
					<div className="pf-card">
						{review ? (
							<>
								<h2>{t("policyReview")}</h2>
								{changed.map((k) => (
									<p key={k}>
										{t(k === "failed" ? "policyFailures" : k)} ·{" "}
										{label(current.rules[k])} →{" "}
										<strong>{label(draft[k])}</strong>
									</p>
								))}
								<p>{reason}</p>
								<button
									disabled={busy}
									type="button"
									onClick={() => preview(false)}
								>
									{t("policyEdit")}
								</button>
							</>
						) : (
							<>
								<h2>{t("teams")}</h2>
								{fields.map((k) => (
									<div key={k}>
										{k === "requiredProjects" && <h2>{t("policyGrade")}</h2>}
										{k === "missed" && <h2>{t("supportRules")}</h2>}
										<label htmlFor={k}>
											{t(k === "failed" ? "policyFailures" : k)}
											{k === "allowExceptions" ? (
												<input
													id={k}
													type="checkbox"
													checked={draft[k]}
													onChange={(e) =>
														edit({ ...draft, [k]: e.target.checked })
													}
												/>
											) : (
												<input
													id={k}
													required
													type="number"
													min={1}
													max={
														k === "reminderHours"
															? 168
															: k === "requiredProjects"
																? 30
																: 100
													}
													value={draft[k] || ""}
													onChange={(e) =>
														edit({ ...draft, [k]: Number(e.target.value) })
													}
												/>
											)}
										</label>
									</div>
								))}
								{draft.teamMin > draft.teamMax && (
									<p role="alert">{t("policyBounds")}</p>
								)}
								<label>
									{t("policyReason")}
									<input
										required
										minLength={5}
										maxLength={500}
										value={reason}
										onChange={(e) => explain(e.target.value)}
									/>
								</label>
							</>
						)}
						{error}
						{status === "policySaved" && !changed.length && (
							<output>{t(status)}</output>
						)}
						<button
							className="action"
							type="submit"
							disabled={
								!changed.length || !valid || busy || reason.trim().length < 5
							}
						>
							{t(review ? "policyConfirm" : "policyReview")}
						</button>
					</div>
				</form>
				<nav className="academy-links" aria-label={t("policies")}>
					<Link to={address("admin", "content")}>{t("policyGrade")}</Link>
					<Link to={address("admin", "programs")}>{t("policyDuration")}</Link>
					<Link to={address("admin", "reports")}>{t("policyRank")}</Link>
					<Link to={address("admin", "audit")}>{t("audit")}</Link>
				</nav>
			</div>
		</section>
	);
}
