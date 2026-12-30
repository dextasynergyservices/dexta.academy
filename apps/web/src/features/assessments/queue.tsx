import { reviewOversight, staffList } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StatusLabel } from "@/components/ui/status-label";
import { api } from "@/lib/api";
import { displayDate } from "../learning/month";
import { ActiveFilters, useChoice, useReturnScroll } from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { address } from "../shell/navigation";
import { ScopePicker } from "../shell/track-picker";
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
>(rows: T[], resetPage: () => void) {
	const { t } = useTranslation("assessments");
	const [query, search] = useState("");
	const [order, sort] = useChoice(
		"queueOrder",
		["order", "newest", "oldest", "byName"] as const,
		"order",
	);
	const visible = rows;
	const controls = (
		<>
			<div className="queue-controls">
				<label>
					<Search size={17} aria-hidden="true" />
					<input
						type="search"
						aria-label={t("searchQueue")}
						placeholder={t("findReview")}
						value={query}
						maxLength={100}
						onChange={(e) => {
							resetPage();
							search(e.target.value);
						}}
					/>
				</label>
				<select
					aria-label={t("sortQueue")}
					value={order}
					onChange={(e) => {
						const v = e.target.value;
						if (
							v === "order" ||
							v === "oldest" ||
							v === "newest" ||
							v === "byName"
						) {
							resetPage();
							sort(v);
						}
					}}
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
			<ActiveFilters
				items={[
					query && {
						id: "query",
						label: query,
						remove: () => {
							search("");
							resetPage();
						},
					},
					order !== "order" && {
						label: t(order),
						remove: () => {
							sort("order");
							resetPage();
						},
					},
				]}
			/>
		</>
	);
	return {
		q: query,
		order,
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
			<span className="queue-state">
				<StatusLabel tone={item.reviewed ? "success" : "warning"}>
					{t(item.reviewed ? "reviewed" : "awaitingReview")}
				</StatusLabel>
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
	const [filter, setFilter] = useChoice<Filter>(
		"queueStatus",
		["pending", "reviewed", "all"],
		"all",
	);
	const [size, resize] = usePageSize();
	const [history, move] = useState<string[]>([]);
	const page = history.length,
		after = history.at(-1);
	const [revision, retry] = useState(0);
	const [failed, fail] = useState(false);
	const [data, show] = useState<List>();
	const view = useQueueView(data?.rows ?? [], () => move([]));
	const { q, order } = view;
	const [expanded, expand] = useState(false);
	const [selected, inspect] = useState<List["rows"][number]>();
	useReturnScroll(!!selected);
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
				body: {
					scope: scope || undefined,
					filter,
					page,
					after,
					size,
					q,
					order,
				},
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
	}, [scope, filter, page, after, size, q, order, revision, tracks]);
	const current = tracks?.find((x) => x.id === scope);
	function reset() {
		view.reset();
		show(undefined);
		fail(false);
		move([]);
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
					{tracks && tracks.length > 1 && (
						<ScopePicker
							label={t("track")}
							all={s("allTracks")}
							options={tracks}
							value={scope}
							choose={(id) => {
								reset();
								pick(id);
							}}
						/>
					)}
					<div className="staff-caption">
						{(current ?? tracks?.[0]) &&
							new Set(
								(current ? [current] : (tracks ?? [])).map((x) => x.cohortId),
							).size === 1 &&
							`${(current ?? tracks?.[0])?.name.split(" · ")[0]} · `}
						{s("admin")}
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
							<div className="between">
								<strong role="status">
									{t("matchingReviews", { count: data.total })}
								</strong>
								{!expanded && (q || order !== "order") && (
									<button
										type="button"
										className="jump-link"
										onClick={() => expand(true)}
									>
										{q || t(order)}
									</button>
								)}
							</div>
							<div hidden={!expanded}>{view.controls}</div>
							<div className="dashboard-list review-rows">
								{!data.rows.length && <p>{t("clear")}</p>}
								{view.visible.map((x) => (
									<div key={x.id}>
										<ReviewRow overview item={x} inspect={() => inspect(x)} />
									</div>
								))}
							</div>
							{
								<CursorPager
									history={history}
									move={move}
									size={size}
									resize={resize}
									next={
										(page + 1) * Number(size) < data.total
											? data.rows.at(-1)?.id
											: null
									}
								/>
							}
						</>
					)}
				</>
			)}
		</section>
	);
}
