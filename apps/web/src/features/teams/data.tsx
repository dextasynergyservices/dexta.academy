import { type TeamSummary, teamList } from "@dexta/pkg-contracts";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

function problem(status?: number) {
	if (!navigator.onLine) return "offline";
	if (status === 403 || status === 404 || status === 401) return "denied";
	if (status === 409) return "conflict";
	if (status === 422) return "invalid";
	return "error";
}
type Issue = ReturnType<typeof problem>;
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
							: { key: query, error: problem(r.response.status) },
					);
			})
			.catch(() => {
				if (!controller.signal.aborted) set({ key: query, error: problem() });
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
	const { t } = useTranslation("teams");
	return error ? (
		<div role="alert">
			{t(error)}{" "}
			<button type="button" className="action" onClick={retry}>
				{t("retry")}
			</button>
		</div>
	) : (
		<div className="panel skeleton" role="status">
			{t("loading")}
		</div>
	);
}
export function useWrite(saved: () => void) {
	const { t } = useTranslation("teams");
	const [error, fail] = useState<Issue>();
	const [busy, wait] = useState(false);
	async function send(request: () => Promise<Result>) {
		if (busy) return;
		fail(undefined);
		wait(true);
		try {
			const r = await request();
			if (!r.response.ok) fail(problem(r.response.status));
			else saved();
		} catch {
			fail(problem());
		} finally {
			wait(false);
		}
	}
	return { send, busy, error: error && <p role="alert">{t(error)}</p> };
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
			<p>
				{data?.length
					? data.map((x) => `${x.name} · ${x.title}`).join(", ")
					: t("empty")}
			</p>
		)
	);
}
export function People({ team }: { team: TeamSummary }) {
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
					</div>
					<small>{t(m.active ? "assigned" : "inactive")}</small>
				</li>
			))}
		</ul>
	);
}
