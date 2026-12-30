import {
	type TeamSpace,
	type TeamSummary,
	teamList,
} from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

import { type Issue, issue, RequestFailure } from "@/lib/feedback";
import { Feedback, Placeholder } from "../shell/states";

type Result = { data?: unknown; response: Response };
export function useRead<T>(
	key: string,
	read: (signal: AbortSignal) => Promise<Result>,
	schema: { parse: (value: unknown) => T },
) {
	const [attempt, again] = useState(0);
	const [result, set] = useState<{ key: string; data?: T; error?: Issue }>();
	const request = useRef(read);
	useEffect(() => {
		request.current = read;
	});
	const query = key && `${key}:${attempt}`;
	useEffect(() => {
		if (!query) return;
		const controller = new AbortController();
		const signal = AbortSignal.any([
			controller.signal,
			AbortSignal.timeout(12000),
		]);
		request
			.current(signal)
			.then((r) => {
				if (!controller.signal.aborted)
					set(
						r.data
							? { key: query, data: schema.parse(r.data) }
							: {
									key: query,
									error: issue(new RequestFailure(r.response.status)),
								},
					);
			})
			.catch((e) => {
				if (!controller.signal.aborted) set({ key: query, error: issue(e) });
			});
		return () => controller.abort();
	}, [query, schema]);
	const current = query && result?.key === query ? result : undefined;
	const reload = () => again((x) => x + 1);
	return {
		data: current?.data,
		reload,
		state:
			query && !current?.data ? (
				<ReadState error={current?.error} retry={reload} />
			) : null,
	};
}
function ReadState({ error, retry }: { error?: Issue; retry: () => void }) {
	return error ? (
		<Feedback error={error} retry={retry} />
	) : (
		<Placeholder layout="rows" />
	);
}
export function useWrite(saved: () => void) {
	const lock = useRef(false);
	const [error, fail] = useState<Issue>();
	const [busy, wait] = useState(false);
	async function send(request: () => Promise<Result>) {
		if (lock.current) return;
		lock.current = true;
		fail(undefined);
		wait(true);
		try {
			const r = await request();
			if (!r.response.ok) {
				fail(issue(new RequestFailure(r.response.status), true));
				return;
			}
		} catch (e) {
			fail(issue(e, true));
			return;
		} finally {
			lock.current = false;
			wait(false);
		}
		saved();
	}
	return { send, busy, error: error && <Feedback error={error} /> };
}
export function useTeams(enrollment: string) {
	return useRead<TeamSummary[]>(
		enrollment,
		(signal) =>
			api.GET("/api/v1/learning/{id}/teams", {
				params: { path: { id: enrollment } },
				signal,
			}),
		teamList,
	);
}
export function TeamTeaser({ enrollment }: { enrollment: string }) {
	const { t } = useTranslation("teams");
	const { data, state } = useTeams(enrollment);
	return (
		state ?? (
			<div className="flow">
				{data?.length
					? data.map((x) => (
							<div key={x.id}>
								<strong>{x.name}</strong> · {x.title}
								{x.status !== "scheduled" && (
									<Link
										className="jump-link"
										to="/app/$page"
										params={{ page: "community" }}
										hash={`channel=team:${x.id}`}
									>
										{t("joinDiscussion")} →
									</Link>
								)}
							</div>
						))
					: t("empty")}
			</div>
		)
	);
}
export function People({
	team,
	tasks,
}: {
	team: TeamSummary;
	tasks?: TeamSpace["tasks"];
}) {
	const { t } = useTranslation("teams");
	return (
		<ul className="tm-people">
			{team.members.map((m) => (
				<li key={m.enrollment}>
					<span aria-hidden="true">
						{m.name
							.split(" ")
							.slice(0, 2)
							.map((x) => x[0])
							.join("")}
					</span>
					<div>
						<strong>{m.name}</strong>
						<small>
							{m.track === m.role ? m.track : `${m.track} · ${m.role}`}
						</small>
						<p>{m.responsibility}</p>
						{tasks && m.active && (
							<MemberTasks
								tasks={tasks.filter((x) => x.owner === m.enrollment)}
							/>
						)}
					</div>
					<small>{t(m.active ? "assigned" : "inactive")}</small>
				</li>
			))}
		</ul>
	);
}
function MemberTasks({ tasks }: { tasks: TeamSpace["tasks"] }) {
	const { t } = useTranslation("teams");
	const count = tasks.filter((x) => x.status === "done").length;
	const blocked = tasks.filter((x) => x.status === "blocked").length;
	return (
		<div className="member-work">
			<small>
				{tasks.length
					? t("progress", { count, total: tasks.length })
					: t("noTasks")}
				{blocked > 0 && ` · ${t("blocked")} ${blocked}`}
			</small>
			{tasks.length > 0 && (
				<progress aria-label={t("tasks")} value={count} max={tasks.length} />
			)}
		</div>
	);
}
