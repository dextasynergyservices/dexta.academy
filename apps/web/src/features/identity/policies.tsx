import { businessPolicy, operatingRules } from "@dexta/pkg-contracts";
import {
	ArrowRight,
	BookOpen,
	CalendarDays,
	ChevronRight,
	Clock,
	Folder,
	GraduationCap,
	History,
	Layers,
	LifeBuoy,
	Minus,
	Plus,
	Shield,
	Users,
} from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { askDiscard } from "@/components/ui/discard";
import "./policies.css";
import { Link, useBlocker } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ensureOk, type Issue, issue } from "@/lib/feedback";
import { api } from "../../lib/api";
import { address } from "../shell/navigation";
import { Placeholder } from "../shell/states";
import "./profile.css";

type Policy = ReturnType<typeof businessPolicy.parse>;
type Field = keyof Policy["rules"];
const fields = operatingRules.keyof().options;
const groups = [
	{
		icon: Users,
		heading: "teams",
		description: "teamRuleHint",
		keys: ["teamMin", "teamMax"],
	},
	{
		icon: LifeBuoy,
		heading: "supportLimits",
		description: "flagExplain",
		keys: ["missed", "failed", "inactiveDays"],
	},
	{
		icon: Clock,
		heading: "deadlineRules",
		description: "deadlineHint",
		keys: ["reminderHours"],
	},
	{
		icon: GraduationCap,
		heading: "graduationRules",
		description: "gradeExplain",
		keys: ["requiredProjects"],
	},
] as const;
const destinations = [
	["content", "policyGrade", "trackRulesHint", BookOpen],
	["programs", "policyDuration", "durationHint", Folder],
	["cohorts", "cohorts", "cohortRulesHint", Users],
	["calendar", "releaseRules", "releaseHint", CalendarDays],
	["reports", "policyRank", "rankHint", Shield],
	["audit", "audit", "auditHint", History],
] as const;
export default function Policies() {
	const { t } = useTranslation("shell");
	const [current, set] = useState<Policy>();
	const [draft, edit] = useState<Policy["rules"]>();
	const [reason, explain] = useState("");
	const [review, preview] = useState(false);
	const [tick, reload] = useState(0);
	const publishing = useRef(false);
	const [problem, fail] = useState<Issue>();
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
					ensureOk(r.response);
					received(businessPolicy.parse(r.data));
					show("");
				}
			})
			.catch((e) => {
				if (live) {
					fail(issue(e));
					show("policyError");
				}
			});
		return () => {
			live = false;
		};
	}, [tick, received]);
	const busy = status === "busy";
	const changed = fields.filter(
		(k) => draft && current && draft[k] !== current.rules[k],
	);
	const dirty = !!changed.length || !!reason.trim();
	useBlocker({
		disabled: !dirty,
		enableBeforeUnload: dirty,
		shouldBlockFn: async () => busy || !(await askDiscard()),
	});
	const error = status === "policyError" && (
		<div role="alert">
			{problem
				? t(problem)
				: t(current ? "policySaveFailed" : "policyLoadFailed")}{" "}
			<button
				type="button"
				className="under"
				disabled={busy}
				onClick={async () => {
					if (!dirty || (await askDiscard())) {
						preview(false);
						reload(tick + 1);
					}
				}}
			>
				{t("policyReload")}
			</button>
		</div>
	);
	if (!current || !draft)
		return (
			<section className="panel flow">
				{error || <Placeholder layout="form" />}
			</section>
		);
	const valid = operatingRules.safeParse(draft).success;
	const canPublish =
		valid && !!changed.length && !busy && reason.trim().length >= 5;
	const label = (v: boolean | number) =>
		typeof v === "boolean" ? t(v ? "policyOn" : "policyOff") : v;
	const title = (k: Field) => t(k === "failed" ? "policyFailures" : k);
	function numberField(k: Exclude<Field, "allowExceptions">) {
		if (!draft) return null;
		const max =
			k === "reminderHours" ? 168 : k === "requiredProjects" ? 30 : 100;
		const value = draft[k];
		const invalid = !Number.isInteger(value) || value < 1 || value > max;
		const update = (next: number) => {
			edit({ ...draft, [k]: next });
			if (status === "policySaved") show("");
		};
		return (
			<div key={k} className="rule-row" data-edited={changed.includes(k)}>
				<div>
					<label htmlFor={k}>{title(k)}</label>
					{invalid ? (
						<small id={`${k}-hint`} role="alert">
							{t("ruleRange", { max })}
						</small>
					) : (
						changed.includes(k) && (
							<small>{t("wasValue", { value: current?.rules[k] })}</small>
						)
					)}
				</div>
				<div className="rule-step">
					<button
						type="button"
						aria-label={t("decreaseRule", { name: title(k) })}
						disabled={value <= 1}
						onClick={() => update(Math.ceil(value) - 1)}
					>
						<Minus size={16} />
					</button>
					<input
						id={k}
						type="number"
						inputMode="numeric"
						required
						min={1}
						max={max}
						value={value || ""}
						aria-invalid={invalid}
						aria-describedby={invalid ? `${k}-hint` : undefined}
						onChange={(e) => update(Number(e.target.value))}
					/>
					<button
						type="button"
						aria-label={t("increaseRule", { name: title(k) })}
						disabled={value >= max}
						onClick={() => update(Math.floor(value) + 1)}
					>
						<Plus size={16} />
					</button>
				</div>
			</div>
		);
	}
	return (
		<section className="desk profile-page business-settings">
			<div className="desk-heading">
				<div className="rule-bar">
					<h1>{t("policies")}</h1>
					<span className="rule-version">
						<Layers size={15} />
						{current.revision
							? `${t("policyVersion")} ${current.revision}`
							: t("defaultRules")}
					</span>
				</div>
				<p>{t("policyNote")}</p>
			</div>
			<form
				className="rule-layout"
				onSubmit={(e) => {
					e.preventDefault();
					if (canPublish) preview(true);
				}}
			>
				<div className="rule-stack">
					{groups.map(({ icon: Icon, heading, description, keys }) => (
						<section className="panel rule-card" key={heading}>
							<div className="rule-intro">
								<span>
									<Icon size={20} />
								</span>
								<div>
									<h2>{t(heading)}</h2>
									<p>{t(description)}</p>
								</div>
							</div>
							{keys.map(numberField)}
							{heading === "teams" && (
								<>
									{draft.teamMin > draft.teamMax && (
										<p role="alert">{t("policyBounds")}</p>
									)}
									<label
										className="rule-row"
										data-edited={changed.includes("allowExceptions")}
									>
										<span>{title("allowExceptions")}</span>
										<input
											type="checkbox"
											role="switch"
											aria-checked={draft.allowExceptions}
											checked={draft.allowExceptions}
											onChange={(e) => {
												edit({ ...draft, allowExceptions: e.target.checked });
												show("");
											}}
										/>
									</label>
								</>
							)}
						</section>
					))}
				</div>
				<div className="rule-stack rule-side">
					<section className="panel rule-card rule-publish">
						<h2>{t("policyDraft")}</h2>
						<output>
							{status === "policySaved"
								? t("policySaved")
								: changed.length
									? t("changedRules", { count: changed.length })
									: t("unchangedRules")}
						</output>
						{changed.length > 0 && (
							<div className="rule-diff">
								{changed.map((k) => (
									<div key={k}>
										<span>{title(k)}</span>
										<b>
											{label(current.rules[k])} → {label(draft[k])}
										</b>
									</div>
								))}
							</div>
						)}
						<label htmlFor="policy-reason">{t("policyReason")}</label>
						<textarea
							id="policy-reason"
							rows={3}
							placeholder={t("policyPlaceholder")}
							required
							minLength={5}
							maxLength={500}
							value={reason}
							onChange={(e) => {
								explain(e.target.value);
								show("");
							}}
						/>
						{reason.trim().length < 5 && !!changed.length && (
							<small>{t("policyReasonHint")}</small>
						)}
						{!review && error}
						<button
							className="action policy-submit"
							disabled={!canPublish}
							type="submit"
						>
							{t("policyReview")}
							<ArrowRight size={16} />
						</button>
						{dirty && (
							<button
								className="under"
								type="button"
								disabled={busy}
								onClick={async () => {
									if (await askDiscard()) {
										received(current);
										show("");
									}
								}}
							>
								{t("resetDraft")}
							</button>
						)}
					</section>
					<nav
						className="panel rule-card rule-links"
						aria-label={t("otherRules")}
					>
						<h2>{t("otherRules")}</h2>
						{destinations.map(([page, key, info, Icon]) => (
							<Link
								key={page}
								to={address("admin", page)}
								hash={page === "content" ? "kind=policy" : ""}
							>
								<Icon size={18} />
								<span>
									{t(key)}
									<small>{t(info)}</small>
								</span>
								<ChevronRight size={16} />
							</Link>
						))}
					</nav>
				</div>
			</form>
			<Dialog
				open={review}
				onOpenChange={(v) => {
					if (!busy) preview(v);
				}}
			>
				<DialogContent
					className="modal flow rule-review"
					showCloseButton={!busy}
				>
					<DialogTitle>{t("policyReview")}</DialogTitle>
					<DialogDescription>{t("policyNote")}</DialogDescription>
					<div className="rule-diff">
						{changed.map((k) => (
							<div key={k}>
								<span>{title(k)}</span>
								<b>
									{label(current.rules[k])} → {label(draft[k])}
								</b>
							</div>
						))}
					</div>
					<div>
						<strong>{t("policyReason")}</strong>
						<p>{reason}</p>
					</div>
					{error}
					<div className="rule-bar">
						<button
							type="button"
							disabled={busy}
							onClick={() => preview(false)}
						>
							{t("policyEdit")}
						</button>
						<button
							type="button"
							className="action"
							disabled={!canPublish}
							aria-busy={busy}
							onClick={async () => {
								if (publishing.current) return;
								publishing.current = true;
								show("busy");
								try {
									const r = await api.POST("/api/v1/business-policies", {
										body: { revision: current.revision, rules: draft, reason },
										signal: AbortSignal.timeout(12000),
									});
									ensureOk(r.response);
									received(businessPolicy.parse(r.data));
									show("policySaved");
								} catch (e) {
									fail(issue(e, true));
									show("policyError");
								} finally {
									publishing.current = false;
								}
							}}
						>
							{t("policyConfirm")}
						</button>
					</div>
				</DialogContent>
			</Dialog>
		</section>
	);
}
