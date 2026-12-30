import {
	learningHome,
	type Pathway,
	pathway,
	type SyncEntry,
	syncBatch,
} from "@dexta/pkg-contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { askDiscard } from "@/components/ui/discard";
import { api } from "@/lib/api";
import { reconcileProgress, reflections } from "@/lib/drafts";
import { MyProfile } from "../assessments/profiles";
import { Loading, Problem } from "../shell/states";
import { TrackPicker } from "../shell/track-picker";
import Teams from "../teams/workspace";
import { wat } from "./calendar";
import { LessonSession } from "./lesson";
import Challenges from "./projects";
import { rememberLesson, resumeLesson } from "./resume";
import { Study } from "./study";
import "../programs/catalogue.css";
import "./learning.css";

// This cache lives only inside the authorized workspace, which is keyed by account and grants.
type Readings = Map<
	string,
	{ etag: string; scope: string; lessons: Map<string, Lesson> }
>;
type Paths = ReturnType<typeof learningHome.parse>["paths"];
type Lesson = Pathway["lessons"][number];
function chosenPath(account: string) {
	try {
		return sessionStorage.getItem(`path:${account}`);
	} catch {
		return null;
	}
}
function pending(account: string, enrollment: string, version: string) {
	return reflections({ account, enrollment, version: `progress:${version}` });
}
export default function Learning({
	teams = false,
	projects = false,
	profile = false,
	preferences,
	account,
	name,
	home,
}: {
	teams?: boolean;
	projects?: boolean;
	profile?: boolean;
	preferences?: React.ReactNode;
	account: string;
	name: string;
	home: boolean;
}) {
	const { t } = useTranslation("learning");
	const [readings] = useState<Readings>(() => new Map());
	const [connected, setConnected] = useState(navigator.onLine);
	useEffect(() => {
		const update = () => setConnected(navigator.onLine);
		window.addEventListener("online", update);
		window.addEventListener("offline", update);
		return () => {
			window.removeEventListener("online", update);
			window.removeEventListener("offline", update);
		};
	}, []);
	const [invalidated, flag] = useState(false);
	const [paths, list] = useState<Paths>();
	const changeTrack = useNavigate();
	const hashTarget = useLocation({ select: (l) => l.hash });
	const requestedEnrollment = new URLSearchParams(hashTarget).get("enrollment");
	const [enrollment, choose] = useState("");
	useEffect(() => {
		if (requestedEnrollment && paths?.some((p) => p.id === requestedEnrollment))
			choose(requestedEnrollment);
	}, [requestedEnrollment, paths]);
	const [error, fail] = useState(false);
	const [refresh, bump] = useState(0);
	const refreshPaths = useCallback(() => bump((v) => v + 1), []);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/learning", {
				signal: ctrl.signal,
				cache: refresh ? "reload" : "no-store",
			})
			.then(async (r) => {
				if (ctrl.signal.aborted) return;
				const paths = learningHome.parse(r.data).paths;
				if (await reconcileProgress(account, paths).catch(() => false))
					flag(true);
				if (ctrl.signal.aborted) return;
				for (const key of readings.keys())
					if (!paths.some((p) => key === p.id + p.version))
						readings.delete(key);
				list(paths);
				choose(
					(previous) =>
						paths.find((p) => p.id === (previous || chosenPath(account)))?.id ??
						paths[0]?.id ??
						"",
				);
				fail(false);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [refresh, account, readings]);
	if (error)
		return (
			<>
				<Problem state="error" retry={() => bump((v) => v + 1)} />
				{preferences}
			</>
		);
	if (!paths) return <Loading />;
	const current = paths.find((p) => p.id === enrollment);
	if (
		requestedEnrollment &&
		requestedEnrollment !== enrollment &&
		paths.some((p) => p.id === requestedEnrollment)
	)
		return <Loading />;
	if (requestedEnrollment && !paths.some((p) => p.id === requestedEnrollment))
		return <p role="alert">{t("nothing")}</p>;
	if (!current)
		return (
			<section className="panel flow">
				{teams && <h1>{t("teamSpace")}</h1>}
				{!teams && !profile && !projects && (
					<h1>{t(home ? "home" : "learn")}</h1>
				)}
				{invalidated && <p role="alert">{t("changed")}</p>}
				<p>{t("nothing")}</p>
				{preferences}
			</section>
		);
	const picker = (
		<TrackPicker
			label={t("chooseTrack")}
			paths={paths}
			current={current}
			online={connected}
			choose={(id) => {
				void changeTrack({ to: ".", hash: "", replace: true });
				try {
					sessionStorage.setItem(`path:${account}`, id);
				} catch {}
				choose(id);
			}}
		/>
	);
	if (teams)
		return (
			<section className="study flow">
				<div className="study-top">
					<h1>{t("teamSpace")}</h1>
					{picker}
				</div>
				<Teams
					key={current.id}
					enrollment={current.id}
					initial={new URLSearchParams(hashTarget).get("team") ?? undefined}
				/>
			</section>
		);
	if (profile)
		return (
			<section className="pf-learner">
				<MyProfile
					name={name}
					context={`${current.track} · ${current.cohort}`}
					picker={
						paths.length > 1 ? (
							<div className="study-top">
								<div className="study-kicker">
									<i />
									{current.cohort}
								</div>
								{picker}
							</div>
						) : null
					}
					preferences={preferences}
					key={current.id + current.version}
					version={current.version}
					enrollment={current.id}
				/>
			</section>
		);
	return (
		<section className="flow catalogue reader">
			{invalidated && <p role="alert">{t("changed")}</p>}
			<Reader
				projects={projects}
				name={name}
				picker={picker}
				key={account + current.id + current.version + home}
				account={account}
				home={home}
				enrollment={enrollment}
				version={current.version}
				readings={readings}
				online={connected}
				refresh={refreshPaths}
			/>
		</section>
	);
}

function Reader({
	projects,
	name,
	picker,
	account,
	enrollment,
	version,
	home,
	readings,
	online,
	refresh,
}: {
	account: string;
	name: string;
	projects: boolean;
	picker: React.ReactNode;
	enrollment: string;
	version: string;
	home: boolean;
	readings: Readings;
	online: boolean;
	refresh: () => void;
}) {
	const { t } = useTranslation("learning");

	const { t: copy } = useTranslation("content");
	const [data, show] = useState<Pathway>();
	const navigate = useNavigate();
	const hash = useLocation({
		select: (l) =>
			l.hash.startsWith("enrollment=") ||
			["notifications", "notification-centre"].includes(l.hash)
				? ""
				: l.hash.split("&")[0],
	});
	const [requested, chooseLesson] = useState(hash);
	useEffect(() => chooseLesson(hash), [hash]);
	function select(id: string) {
		if (
			home &&
			online &&
			!id.startsWith("test=") &&
			!["team", "ranking", "activities", "calendar", "home"].includes(id)
		) {
			void navigate({ to: "/app/$page", params: { page: "learn" }, hash: id });
			return;
		}
		if (id === "home") id = "";
		history.pushState(
			history.state,
			"",
			location.pathname + location.search + (id ? `#${id}` : ""),
		);
		chooseLesson(id);
		window.scrollTo(0, 0);
	}
	useEffect(() => {
		const change = () => chooseLesson(location.hash.slice(1).split("&")[0]);
		window.addEventListener("hashchange", change);
		return () => window.removeEventListener("hashchange", change);
	}, []);
	const [tab, switchTab] = useState<
		"overview" | "learn" | "calendar" | "progress"
	>(home ? "overview" : "learn");

	const [mutations, queue] = useState<SyncEntry[]>([]);
	const [syncing, busy] = useState(false);
	const [error, fail] = useState<"fail" | "conflict" | "later">();
	const [last, stamp] = useState("");
	const [cycle, bump] = useState(0);
	const cache = pending(account, enrollment, version);
	function reload() {
		bump((v) => v + 1);
	}
	useEffect(() => {
		function network() {
			if (navigator.onLine) bump((v) => v + 1);
		}
		window.addEventListener("focus", network);

		return () => {
			window.removeEventListener("focus", network);
		};
	}, []);
	useEffect(() => {
		const ctrl = new AbortController();
		const store = pending(account, enrollment, version);
		async function load() {
			if (!online) {
				busy(false);
				return;
			}
			busy(true);
			fail(undefined);
			try {
				const draft = await store.get().catch(() => undefined);
				const changes = draft
					? syncBatch.parse(JSON.parse(draft.text)).changes
					: [];
				if (ctrl.signal.aborted) return;
				queue(changes);
				const fetchPath = async () => {
					const result = await api.GET("/api/v1/learning/{id}", {
						params: { path: { id: enrollment } },
						signal: ctrl.signal,
						cache: cycle ? "reload" : "no-store",
					});
					if (
						[401, 403, 404].includes(result.response.status) ||
						(result.data && result.data.version !== version)
					) {
						if (!result.data) await store.clear().catch(() => {});
						readings.delete(enrollment + version);
						show(undefined);
						refresh();
						throw Error();
					}
					const path = pathway.parse(result.data);
					const etag = result.response.headers.get("ETag");
					const key = enrollment + version;
					if (!ctrl.signal.aborted && etag) {
						const entry = readings.get(key);
						if (!entry || entry.scope !== path.scope || entry.etag !== etag) {
							readings.set(key, {
								etag,
								scope: path.scope,
								lessons: new Map(
									path.lessons
										.filter((l) => !l.locked)
										.map((l) => [l.id, { ...l, complete: false }]),
								),
							});
						}
					}
					return path;
				};
				let next = await fetchPath();
				if (changes.length) {
					const response = await api.POST("/api/v1/learning/sync", {
						body: { changes },
						signal: ctrl.signal,
					});
					if (response.data) {
						await store.clear();
						queue([]);
						next = await fetchPath();
					} else
						fail(
							response.error?.code === "ACTIVITY_CLOSED" ? "later" : "conflict",
						);
				}
				if (!ctrl.signal.aborted) {
					show(next);
					stamp(new Date().toISOString());
				}
			} catch {
				if (!ctrl.signal.aborted) fail("fail");
			} finally {
				if (!ctrl.signal.aborted) busy(false);
			}
		}
		void load();
		return () => ctrl.abort();
	}, [account, enrollment, version, cycle, online, refresh, readings]);
	async function write(
		lesson: Lesson,
		action: SyncEntry["action"],
		resources?: string | string[],
		form?: FormData,
	) {
		if (!data || syncing) return false;
		busy(true);
		fail(undefined);
		const entries = (Array.isArray(resources) ? resources : [resources]).map(
			(resource) => {
				const record = resource
					? data.progress.find((r) => r.resource === resource)
					: data.reflections.find((r) => r.lesson === lesson.id);
				const previous = mutations.filter(
					(m) => m.lesson === lesson.id && m.resource === resource,
				);
				const entry: SyncEntry = {
					idempotencyKey: crypto.randomUUID(),
					enrollment,
					version,
					lesson: lesson.id,
					resource,
					revision: (record?.revision ?? 0) + previous.length,
					action,
					reflection: form?.get("reflection")?.toString(),
					blocker: form?.get("blocker")?.toString(),
				};
				return entry;
			},
		);
		try {
			const batch = syncBatch.parse({ changes: [...mutations, ...entries] });
			await cache.put(JSON.stringify(batch));
			queue(batch.changes);
			if (navigator.onLine) reload();
			return true;
		} catch {
			fail("fail");
			return false;
		} finally {
			busy(false);
		}
	}
	const selected =
		data && requested.startsWith("course=")
			? (resumeLesson(
					data,
					data.lessons.filter((l) => l.courseId === requested.slice(7)),
					true,
				)?.id ?? requested)
			: requested.replace(/^practice=/, "");
	useEffect(() => {
		if (data?.lessons.some((l) => l.id === selected && !l.locked))
			rememberLesson(data, selected);
	}, [data, selected]);
	if (!data)
		return error ? <Problem state="error" retry={reload} /> : <Loading />;

	const subpage =
		home &&
		(selected.startsWith("team=") ||
			selected.startsWith("test=") ||
			["team", "ranking", "activities", "calendar"].includes(selected))
			? selected
			: "";
	const current = data.lessons.find((l) => l.id === selected);
	const cached = readings.get(enrollment + version);
	const reading =
		!online && current && !current.locked && cached?.scope === data.scope
			? cached.lessons.get(selected)
			: undefined;
	const selectedLesson =
		reading && current ? { ...reading, complete: current.complete } : current;
	const release = data.activities.find((a) => a.lesson === selected);
	return (
		<>
			{!projects && selected && !subpage && !selectedLesson && (
				<p role="alert">{t("conflict")}</p>
			)}
			{!online && <p role="status">{t("offline")}</p>}
			{mutations.length > 0 && (
				<p role="status">
					{t("pending")} · {mutations.length}
				</p>
			)}
			{error && (
				<div className="panel flow">
					<p role="alert">{t(error)}</p>
					<div className="cat-actions">
						<button type="button" onClick={reload}>
							{t("retry")}
						</button>
						{!!mutations.length && (
							<button
								type="button"
								onClick={async () => {
									if (await askDiscard()) {
										await cache.clear();
										queue([]);
										reload();
									}
								}}
							>
								{copy("remove")}
							</button>
						)}
					</div>
				</div>
			)}
			{projects ? (
				<Challenges
					practice={{ changes: mutations, disabled: syncing || !!error, write }}
					data={data}
					account={account}
					focus={requested}
					picker={picker}
				/>
			) : selectedLesson && release ? (
				<LessonSession
					startPractice={requested.startsWith("practice=")}
					key={selectedLesson.id}
					lesson={selectedLesson}
					data={data}
					release={release}
					select={select}
					back={() => {
						switchTab("learn");
						select("");
					}}
					online={online}
					disabled={syncing || !!error}
					changes={mutations}
					write={write}
					failed={() => fail("fail")}
				/>
			) : (
				<Study
					account={account}
					refresh={reload}
					subpage={subpage}
					name={name}
					picker={picker}
					data={data}
					home={home}
					tab={tab}
					switchTab={switchTab}
					select={select}
				/>
			)}
			{last && (
				<small>
					{t("last")} · {wat(last)} WAT
				</small>
			)}
		</>
	);
}
