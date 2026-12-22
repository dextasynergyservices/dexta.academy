import { boardSettings, ranking, staffList } from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
export default function Reports() {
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
					set(staffList.parse(r.data).scopes.filter((x) => x.canManage));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, []);
	const scope = tracks?.find((x) => x.id === id)?.id ?? tracks?.[0]?.id;
	return (
		<section className="flow academic">
			<h1>{t("reports")}</h1>
			{!scope ? (
				<p role="status">{t(error ? "error" : tracks ? "none" : "loading")}</p>
			) : (
				<>
					<label className="track-label">
						{t("track")}
						<select value={scope} onChange={(e) => choose(e.target.value)}>
							{tracks?.map((x) => (
								<option value={x.id} key={x.id}>
									{x.name}
								</option>
							))}
						</select>
					</label>
					<Settings
						key={scope}
						scope={scope}
						changed={() => refresh((n) => n + 1)}
					/>
					<h2>{t("leaderPreview")}</h2>
					<Ranking staff id={scope} key={scope + revision} />
				</>
			)}
		</section>
	);
}
function Settings({ scope, changed }: { scope: string; changed: () => void }) {
	const { t } = useTranslation("assessments");
	const [data, set] = useState<ReturnType<typeof boardSettings.parse>>();
	const [reason, edit] = useState("");
	const [status, state] = useState<"error" | "saved" | "conflict">();
	useEffect(() => {
		let live = true;
		api
			.GET("/api/v1/academic-tracks/{id}/leaderboard", {
				params: { path: { id: scope } },
				cache: "no-store",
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
	}, [scope]);
	async function save() {
		if (!data) return;
		const { enabled, included, revision } = data;
		try {
			const r = await api.POST("/api/v1/leaderboard/settings", {
				body: { scope, revision, enabled, included, reason },
			});
			if (!r.data) throw Error();
			set({ ...data, revision: revision + 1 });
			edit("");
			state("saved");
			changed();
		} catch {
			state("conflict");
		}
	}
	return (
		<details>
			<summary>{t("board")}</summary>
			<section className="panel flow">
				{data && (
					<>
						<p>{t("minimum")}</p>
						<label className="option">
							<input
								type="checkbox"
								checked={data.enabled}
								onChange={(e) => set({ ...data, enabled: e.target.checked })}
							/>
							{t("enable")}
						</label>
						{data.choices.map((x) => (
							<label key={x.id} className="option">
								<input
									type="checkbox"
									checked={data.included.includes(x.id)}
									onChange={(e) =>
										set({
											...data,
											included: e.target.checked
												? [...data.included, x.id]
												: data.included.filter((id) => id !== x.id),
										})
									}
								/>
								{x.title} · {t("week")} {x.week}
							</label>
						))}
						<label>
							{t("policyReason")}
							<input value={reason} onChange={(e) => edit(e.target.value)} />
						</label>
						<button
							type="button"
							onClick={save}
							disabled={
								reason.trim().length < 3 ||
								(data.enabled && !data.included.length)
							}
						>
							{t("apply")}
						</button>
					</>
				)}
				{status && <p role="status">{t(status)}</p>}
			</section>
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
				body: { id, window: filter, page },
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
	}, [id, page, filter, tick, staff]);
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
					<label>
						{t("board")}
						<select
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
						</select>
					</label>
					<div className="dashboard-list">
						{!data.count && <p>{t("minimum")}</p>}
						{data.rows.map((x) => (
							<div className="dashboard-item" key={x.alias}>
								<strong>#{x.rank}</strong>
								<span className="tools">
									<span className="desk-avatar">{x.alias.slice(0, 2)}</span>
									<span>
										{x.alias}
										<small>{t("assessments")}</small>
									</span>
								</span>
								<strong>{x.score}%</strong>
							</div>
						))}
					</div>
					{data.count > 20 && (
						<div className="tools">
							<button
								type="button"
								disabled={!page}
								onClick={() => go(page - 1)}
							>
								{t("back")}
							</button>
							<button
								type="button"
								disabled={(page + 1) * 20 >= data.count}
								onClick={() => go(page + 1)}
							>
								{t("next")}
							</button>
						</div>
					)}
					<small>
						{t("asOf")} · {new Date(data.asOf).toLocaleString()}
					</small>
				</>
			)}
		</section>
	);
}
