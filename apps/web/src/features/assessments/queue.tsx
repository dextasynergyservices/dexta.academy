import { reviewOversight, staffList } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { displayDate } from "../learning/month";
import { address } from "../shell/navigation";
import "./style.css";

type Filter = "all" | "pending" | "reviewed";
type List = ReturnType<typeof reviewOversight.parse>;
export function QueueHeader({
	admin = false,
	filter,
	change,
}: {
	admin?: boolean;
	filter: Filter;
	change: (f: Filter) => void;
}) {
	const { t } = useTranslation("assessments");
	return (
		<>
			<div className="review-heading">
				<h1>{t("queue")}</h1>
				<p>{t(admin ? "oversightIntro" : "rubricIntro")}</p>
			</div>
			<div className="tools review-tabs">
				{(["all", "pending", "reviewed"] as const).map((f) => (
					<button
						key={f}
						type="button"
						aria-pressed={filter === f}
						onClick={() => change(f)}
					>
						{t(f === "pending" ? "waiting" : f)}
					</button>
				))}
			</div>
		</>
	);
}
export function useQueueView<
	T extends { name: string; title: string; submitted: string },
>(rows: T[]) {
	const { t, i18n } = useTranslation("assessments");
	const [query, search] = useState("");
	const [order, sort] = useState("order");
	const text = query.toLocaleLowerCase().trim();
	const visible = rows.filter((item) =>
		`${item.name} ${item.title}`.toLocaleLowerCase().includes(text),
	);
	if (order === "byName")
		visible.sort((a, b) => a.name.localeCompare(b.name, i18n.language));
	else if (order !== "order")
		visible.sort(
			(a, b) =>
				(Date.parse(a.submitted) - Date.parse(b.submitted)) *
				(order === "oldest" ? 1 : -1),
		);
	const controls = rows.length ? (
		<div className="queue-controls">
			<label>
				<Search size={17} aria-hidden="true" />
				<input
					type="search"
					aria-label={t("searchQueue")}
					placeholder={t("findReview")}
					value={query}
					onChange={(e) => search(e.target.value)}
				/>
			</label>
			<select
				aria-label={t("sortQueue")}
				value={order}
				onChange={(e) => sort(e.target.value)}
			>
				{(["order", "oldest", "newest", "byName"] as const).map((key) => (
					<option key={key} value={key}>
						{t(key)}
					</option>
				))}
			</select>
			<small role="status">
				{visible.length
					? t("resultCount", { count: visible.length })
					: t("noMatches")}
			</small>
		</div>
	) : null;
	return {
		visible,
		controls,
		reset: () => {
			search("");
			sort("order");
		},
	};
}
export function ReviewRow({
	item,
	inspect,
	overview = false,
}: {
	overview?: boolean;
	item: Pick<List["rows"][number], "name" | "title" | "submitted" | "reviewed">;
	inspect: () => void;
}) {
	const { t, i18n } = useTranslation("assessments");
	return (
		<button
			type="button"
			className="dashboard-item submission-row"
			onClick={inspect}
			title={displayDate(item.submitted, i18n.language, {
				dateStyle: "medium",
				timeStyle: "short",
			})}
		>
			<span className="desk-avatar" aria-hidden="true">
				{item.name
					.split(" ")
					.slice(0, 2)
					.map((w) => w[0])
					.join("")}
			</span>
			<span className="item-copy">
				<strong>{item.name}</strong>
				<small>
					{item.title}
					{overview && (
						<> · {t(item.reviewed ? "reviewed" : "awaitingReview")}</>
					)}
				</small>
			</span>
			<time dateTime={item.submitted}>
				{displayDate(item.submitted, i18n.language, {
					dateStyle: "medium",
					timeStyle: "short",
				})}{" "}
				WAT
			</time>
			<span className="queue-state" data-reviewed={item.reviewed}>
				{t(item.reviewed ? "reviewed" : "awaitingReview")}
			</span>
			<span className="staff-action">
				{t("review")} <ChevronRight size={15} aria-hidden="true" />
			</span>
		</button>
	);
}
export function Oversight() {
	const { t, i18n } = useTranslation("assessments");
	const { t: s } = useTranslation("shell");
	const [tracks, list] =
		useState<ReturnType<typeof staffList.parse>["scopes"]>();
	const [scope, pick] = useState("");
	const [filter, setFilter] = useState<Filter>("all");
	const [page, go] = useState(0);
	const [revision, retry] = useState(0);
	const [failed, fail] = useState(false);
	const [data, show] = useState<List>();
	const view = useQueueView(data?.rows ?? []);
	const [expanded, expand] = useState(false);
	const [selected, inspect] = useState<List["rows"][number]>();
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/staff", {
				signal: ctrl.signal,
				cache: revision ? "reload" : "no-store",
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const scopes = staffList
					.parse(r.data)
					.scopes.filter((x) => x.canManage);
				list(scopes);
				pick((old) => (scopes.some((x) => x.id === old) ? old : ""));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [revision]);
	useEffect(() => {
		if (!tracks?.length) return;
		const ctrl = new AbortController();
		api
			.POST("/api/v1/staff/review-oversight", {
				body: { scope: scope || undefined, filter, page },
				signal: ctrl.signal,
				cache: revision ? "reload" : "no-store",
			})
			.then((r) => {
				if (!ctrl.signal.aborted) show(reviewOversight.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [scope, filter, page, revision, tracks]);
	const current = tracks?.find((x) => x.id === scope);
	function reset() {
		view.reset();
		show(undefined);
		fail(false);
		go(0);
	}
	return (
		<section className="academic flow queue-page oversight-desk">
			{selected ? (
				<>
					<div className="tools">
						<button type="button" onClick={() => inspect(undefined)}>
							‹ {t("queue")}
						</button>
					</div>
					<h1>{t("submissionInfo")}</h1>
					<section className="panel flow">
						<h2>{selected.name}</h2>
						<p>
							{selected.title} ·{" "}
							{t(selected.reviewed ? "reviewed" : "awaitingReview")}
						</p>
						<time dateTime={selected.submitted}>
							{displayDate(selected.submitted, i18n.language, {
								dateStyle: "full",
								timeStyle: "short",
							})}{" "}
							WAT
						</time>
						<Link
							className="jump-link"
							to={address("admin", "learners")}
							hash={`learner=${selected.enrollment}`}
						>
							{t("followLearner")}
						</Link>
					</section>
				</>
			) : (
				<>
					<div className="staff-caption">
						{(current ?? tracks?.[0]) &&
							new Set(
								(current ? [current] : (tracks ?? [])).map((x) => x.cohortId),
							).size === 1 &&
							`${(current ?? tracks?.[0])?.name.split(" · ")[0]} · `}
						{s("admin")}
						{tracks && tracks.length > 1 && (
							<select
								className="scope-chip"
								aria-label={t("track")}
								value={scope}
								onChange={(e) => {
									reset();
									pick(e.target.value);
								}}
							>
								<option value="">{s("allTracks")}</option>
								{tracks.map((x) => (
									<option key={x.id} value={x.id}>
										{x.name}
									</option>
								))}
							</select>
						)}
					</div>
					<div className="oversight-heading">
						<button
							type="button"
							className="review-filter"
							aria-expanded={expanded}
							onClick={() => expand(!expanded)}
						>
							<SlidersHorizontal size={16} />
							{t("filterQueue")}
						</button>
						<QueueHeader
							admin
							filter={filter}
							change={(f) => {
								if (f !== filter) {
									reset();
									setFilter(f);
								}
							}}
						/>
					</div>
					{failed ? (
						<button
							type="button"
							onClick={() => {
								reset();
								retry(revision + 1);
							}}
						>
							{t("retry")}
						</button>
					) : !data ? (
						<p role="status">
							{t(tracks && !tracks.length ? "none" : "loading")}
						</p>
					) : (
						<>
							<div hidden={!expanded}>{view.controls}</div>
							<div className="dashboard-list review-rows">
								{!data.rows.length && <p>{t("clear")}</p>}
								{view.visible.map((x) => (
									<div key={x.id}>
										<ReviewRow overview item={x} inspect={() => inspect(x)} />
									</div>
								))}
							</div>
							{data.total > 20 && (
								<div className="tools">
									<button
										type="button"
										disabled={!page}
										onClick={() => {
											show(undefined);
											go(page - 1);
										}}
									>
										{t("back")}
									</button>
									<button
										type="button"
										disabled={(page + 1) * 20 >= data.total}
										onClick={() => {
											show(undefined);
											go(page + 1);
										}}
									>
										{t("next")}
									</button>
								</div>
							)}
						</>
					)}
				</>
			)}
		</section>
	);
}
