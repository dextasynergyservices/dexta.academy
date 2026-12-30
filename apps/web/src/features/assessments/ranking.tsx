import { boardSettings, ranking, staffList } from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { Pagination, usePageSize } from "../pagination";
import { ScopePicker } from "../shell/track-picker";
import { CohortComparison } from "./cohort-comparison";
import { History, TrackReport } from "./track-report";
import "./style.css";
export default function Reports({
	role,
	audit = false,
}: {
	role: "mentor" | "admin" | "lead";
	audit?: boolean;
}) {
	const { t } = useTranslation("assessments");
	const [tracks, set] =
		useState<ReturnType<typeof staffList.parse>["scopes"]>();
	const [id, choose] = useState("");
	const [error, fail] = useState(false);
	const [revision, refresh] = useState(0);
	useEffect(() => {
		let live = true;
		api
			.GET("/api/v1/staff", { cache: "no-store" })
			.then((r) => {
				if (live)
					set(
						staffList
							.parse(r.data)
							.scopes.filter((x) => audit || role === "mentor" || x.canManage),
					);
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [role, audit]);
	const scope = audit
		? id
		: (tracks?.find((x) => x.id === id)?.id ?? tracks?.[0]?.id ?? "");
	return (
		<section className="flow academic">
			{tracks && (scope || audit) && (
				<ScopePicker
					all={audit ? t("allAuditScopes") : undefined}
					label={t("track")}
					value={scope}
					options={tracks}
					choose={choose}
				/>
			)}
			<h1>
				{t(
					audit
						? "historyTitle"
						: role === "mentor"
							? "supportTitle"
							: "reports",
				)}
			</h1>
			{!tracks || (!scope && !audit) ? (
				<p role="status">{t(error ? "error" : tracks ? "none" : "loading")}</p>
			) : (
				<>
					{!audit && role !== "mentor" && (
						<CohortComparison
							key={scope}
							tracks={tracks}
							scope={scope}
							choose={choose}
						/>
					)}
					{audit ? (
						<History key={scope} scope={scope} reset={() => choose("")} />
					) : (
						tracks
							?.filter((x) => x.id === scope)
							.map((x) => (
								<TrackReport
									key={scope}
									role={role}
									scope={scope}
									cohort={x.cohortId}
								/>
							))
					)}
					{!audit && role !== "mentor" && (
						<section className="panel flow board-panel">
							<div className="board-heading">
								<div>
									<h2>{t("leaderPreview")}</h2>
									<small>{tracks?.find((x) => x.id === scope)?.name}</small>
								</div>
							</div>
							<Settings
								key={`settings-${scope}`}
								scope={scope}
								changed={() => refresh((n) => n + 1)}
							/>
							<Ranking staff id={scope} key={scope + revision} />
						</section>
					)}
				</>
			)}
		</section>
	);
}
function Settings({ scope, changed }: { scope: string; changed: () => void }) {
	const { t } = useTranslation("assessments");
	const [data, set] = useState<ReturnType<typeof boardSettings.parse>>();
	const [reason, edit] = useState("");
	const [status, state] = useState<
		"error" | "saved" | "conflict" | "pending"
	>();
	const [attempt, retry] = useState(0);
	const pending = status === "pending";
	function update(next: NonNullable<typeof data>) {
		set(next);
		state(undefined);
	}
	useEffect(() => {
		let live = true;
		api
			.GET("/api/v1/academic-tracks/{id}/leaderboard", {
				params: { path: { id: scope } },
				cache: attempt ? "reload" : "no-store",
			})
			.then((r) => {
				if (live) set(boardSettings.parse(r.data));
			})
			.catch(() => {
				if (live) state("error");
			});
		return () => {
			live = false;
		};
	}, [scope, attempt]);
	async function save() {
		if (!data || pending) return;
		state("pending");
		const { enabled, included, revision } = data;
		try {
			const r = await api.POST("/api/v1/leaderboard/settings", {
				body: { scope, revision, enabled, included, reason },
			});
			if (r.response.status === 409) return state("conflict");
			if (!r.data) throw Error();
			set({ ...data, revision: revision + 1 });
			edit("");
			state("saved");
			changed();
		} catch {
			state("error");
		}
	}
	const reload = (
		<button
			type="button"
			onClick={() => {
				state(undefined);
				set(undefined);
				retry((n) => n + 1);
				changed();
			}}
		>
			{t("retry")}
		</button>
	);
	if (!data)
		return status === "error" ? (
			<div role="alert">
				{t("error")} {reload}
			</div>
		) : (
			<p role="status">{t("loading")}</p>
		);
	if (!data.choices.length && !data.enabled)
		return <p>{t("noBoardChoices")}</p>;
	return (
		<details className="board-settings">
			<summary>{t("boardSettings")}</summary>
			<fieldset className="flow" disabled={pending || status === "conflict"}>
				<p>{t("minimum")}</p>
				<label className="option">
					<input
						type="checkbox"
						checked={data.enabled}
						onChange={(e) => update({ ...data, enabled: e.target.checked })}
					/>
					{t("enable")}
				</label>
				<p>{t("boardSelection")}</p>
				<div className="columns">
					{data.choices.map((x) => (
						<label key={x.id} className="option">
							<input
								type="checkbox"
								checked={data.included.includes(x.id)}
								onChange={(e) =>
									update({
										...data,
										included: e.target.checked
											? [...data.included, x.id]
											: data.included.filter((id) => id !== x.id),
									})
								}
							/>
							<span>
								{x.title} · {t("week")} {x.week}
							</span>
						</label>
					))}
				</div>
				{data.enabled && !data.included.length && (
					<p role="status">{t("selectCheck")}</p>
				)}
				<label>
					{t("policyReason")}
					<input
						maxLength={500}
						placeholder={t("reasonHint")}
						value={reason}
						onChange={(e) => {
							edit(e.target.value);
							state(undefined);
						}}
					/>
				</label>
				<button
					type="button"
					onClick={save}
					disabled={
						reason.trim().length < 3 || (data.enabled && !data.included.length)
					}
				>
					{pending ? t("loading") : t("apply")}
				</button>
			</fieldset>
			{status === "conflict" ? (
				<div role="alert">
					{t("boardConflict")} {reload}
				</div>
			) : (
				status && status !== "pending" && <p role="status">{t(status)}</p>
			)}
		</details>
	);
}
export function Ranking({
	id,
	compact = false,
	staff = false,
}: {
	id: string;
	compact?: boolean;
	staff?: boolean;
}) {
	const { t } = useTranslation("assessments");
	const [filter, select] = useState("all");
	const [size, resize] = usePageSize();
	const [page, go] = useState(0);
	const [tick, refresh] = useState(0);
	const [data, set] = useState<ReturnType<typeof ranking.parse>>();
	const [error, fail] = useState(false);
	useEffect(() => {
		let live = true;
		set(undefined);
		fail(false);
		api
			.POST(staff ? "/api/v1/leaderboard/report" : "/api/v1/leaderboard", {
				body: { id, window: filter, size, page },
				cache: tick ? "reload" : "no-store",
			})
			.then((r) => {
				if (live) set(ranking.parse(r.data));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [id, size, page, filter, tick, staff]);
	async function hide(hidden: boolean) {
		try {
			const r = await api.POST("/api/v1/leaderboard/privacy", {
				body: { id, hidden },
			});
			if (!r.data) throw Error();
			refresh((n) => n + 1);
		} catch {
			fail(true);
		}
	}
	if (compact)
		return (
			<small>
				{data?.own
					? `#${data.own.rank} · ${data.own.score}%`
					: t(data?.enabled ? "unranked" : "disabled")}
			</small>
		);
	if (error)
		return (
			<button type="button" onClick={() => refresh((n) => n + 1)}>
				{t("retry")}
			</button>
		);
	if (!data) return <p>{t("loading")}</p>;
	return (
		<section className="academic flow">
			{staff ? (
				data.enabled ? null : (
					<p>{t("disabled")}</p>
				)
			) : (
				<div className="panel flow">
					<small>{t("own")}</small>
					{data.own ? (
						<>
							<strong className="score">#{data.own.rank}</strong>
							<span>
								{data.own.score}% · {data.own.alias}
							</span>
						</>
					) : (
						<p>{t(data.enabled ? "unranked" : "disabled")}</p>
					)}
					<label className="option">
						<input
							type="checkbox"
							checked={data.hidden}
							onChange={(e) => hide(e.target.checked)}
						/>
						{t("optout")}
					</label>
				</div>
			)}
			{data.enabled && (
				<>
					<div className="board-heading">
						<ChoiceField
							label={t(staff ? "boardWindow" : "board")}
							value={filter}
							onChange={(e) => {
								go(0);
								select(e.target.value);
							}}
						>
							<option value="all">{t("cumulative")}</option>
							{Array.from(new Set(data.choices.map((x) => x.week))).map((w) => (
								<option key={w} value={`week-${w}`}>
									{t("week")} {w}
								</option>
							))}
							{data.choices.map((x) => (
								<option key={x.id} value={x.id}>
									{x.title}
								</option>
							))}
						</ChoiceField>
						{staff && (
							<button
								type="button"
								onClick={() => {
									go(0);
									refresh((n) => n + 1);
								}}
							>
								{t("refreshBoard")}
							</button>
						)}
					</div>
					{staff && <small>{t("boardEligibility")}</small>}
					<div className="dashboard-list board-results">
						{!data.count && <p role="status">{t("minimum")}</p>}
						{data.rows.map((x) => (
							<div className="dashboard-item" key={x.alias}>
								<strong>#{x.rank}</strong>
								<span className="board-person">
									<span aria-hidden="true" className="desk-avatar">
										{x.alias.slice(0, 2)}
									</span>
									<span>
										{x.alias}
										<small>{t("boardScore")}</small>
									</span>
								</span>
								<strong>{x.score}%</strong>
							</div>
						))}
					</div>
					{data.count > 0 && (
						<Pagination
							total={Math.ceil(data.count / Number(size))}
							index={page}
							size={size}
							resize={(v) => {
								resize(v);
								go(0);
							}}
							previous={() => go(page - 1)}
							next={() => go(page + 1)}
							more={(page + 1) * Number(size) < data.count}
						/>
					)}
					<small>
						{t("asOf")} ·{" "}
						{new Date(data.asOf).toLocaleString(undefined, {
							timeZone: "Africa/Lagos",
							timeZoneName: "short",
						})}
					</small>
				</>
			)}
		</section>
	);
}
