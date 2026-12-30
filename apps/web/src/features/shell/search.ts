import {
	cohortPage,
	contentMatches,
	learningHome,
	pathway,
	roster,
	teamList,
	workList,
} from "@dexta/pkg-contracts";
import { api } from "@/lib/api";
import type { Page, Role } from "./navigation";
export type Match = {
	page: Page;
	hash: string;
	title: string;
	detail: string;
	kind:
		| "learner"
		| "cohortNav"
		| "teamNav"
		| "courseNav"
		| "lessonNav"
		| "projectNav";
};
type Batch = { items: Match[]; more?: boolean };
export function includesText(title: string, term: string) {
	const normalize = (s: string) =>
		s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
	return normalize(title).includes(normalize(term));
}
async function searchTeams(
	role: "admin" | "lead" | "mentor" | "learner",
	q: string,
	signal: AbortSignal,
	enrollment?: string,
): Promise<Batch> {
	const query = { q, take: 11 };
	const options = { signal, cache: "no-store" as const };
	const response =
		role === "learner" && enrollment
			? await api.GET("/api/v1/learning/{id}/teams", {
					...options,
					params: { path: { id: enrollment }, query },
				})
			: role === "mentor"
				? await api.GET("/api/v1/teams/assigned", {
						...options,
						params: { query },
					})
				: role === "lead" || role === "admin"
					? await api.GET("/api/v1/teams", {
							...options,
							params: { query: { ...query, workspace: role } },
						})
					: undefined;
	const rows = teamList.parse(response?.data);
	return {
		more: rows.length > 10,
		items: rows.slice(0, 10).map((row) => ({
			kind: "teamNav",
			page: "teams",
			hash: `team=${row.id}`,
			title: row.name,
			detail: `${row.title} · ${row.cohortName}`,
		})),
	};
}
async function learning(account: string, q: string, signal: AbortSignal) {
	const options = { signal, cache: "no-store" as const };
	const { paths } = learningHome.parse(
		(await api.GET("/api/v1/learning", options)).data,
	);
	let selected: string | null = null;
	try {
		selected = sessionStorage.getItem(`path:${account}`);
	} catch {}
	const active = paths.find((path) => path.id === selected) ?? paths[0];
	if (!active) return [];
	const params = { path: { id: active.id } };
	const context = `${active.track} · ${active.cohort}`;
	async function lessons(): Promise<Batch> {
		const data = pathway.parse(
			(await api.GET("/api/v1/learning/{id}", { ...options, params })).data,
		);
		const courses = new Set<string>(),
			items: Match[] = [];
		for (const lesson of data.lessons) {
			if (lesson.locked) continue;
			if (!courses.has(lesson.courseId) && includesText(lesson.course, q)) {
				courses.add(lesson.courseId);
				items.push({
					kind: "courseNav",
					page: "learn",
					hash: `course=${lesson.courseId}`,
					title: lesson.course,
					detail: context,
				});
			}
			if (includesText(lesson.title, q))
				items.push({
					kind: "lessonNav",
					page: "learn",
					hash: lesson.id,
					title: lesson.title,
					detail: `${lesson.course} · ${lesson.module}`,
				});
		}
		return { items };
	}
	async function projects(): Promise<Batch> {
		const data = workList.parse(
			(await api.GET("/api/v1/learning/{id}/projects", { ...options, params }))
				.data,
		);
		return {
			items: data
				.filter((x) => includesText(x.brief.title, q))
				.map((x) => ({
					kind: "projectNav",
					page: "projects",
					hash: `project=${x.id}`,
					title: x.brief.title,
					detail: context,
				})),
		};
	}
	return [lessons(), projects(), searchTeams("learner", q, signal, active.id)];
}
async function learners(
	workspace: "mentor" | "lead" | "admin",
	q: string,
	signal: AbortSignal,
): Promise<Batch> {
	const result = roster.parse(
		(
			await api.GET("/api/v1/enrollments", {
				signal,
				cache: "no-store",
				params: { query: { workspace, q, size: "10" } },
			})
		).data,
	);
	return {
		more: !!result.next,
		items: result.items.map((x) => ({
			kind: "learner",
			page: "learners",
			hash: `learner=${x.id}&scope=${x.scope}`,
			title: x.name,
			detail: `${x.cohort} · ${x.track}`,
		})),
	};
}
async function cohorts(
	workspace: "admin" | "lead",
	q: string,
	signal: AbortSignal,
): Promise<Batch> {
	const result = cohortPage.parse(
		(
			await api.GET("/api/v1/cohorts", {
				signal,
				cache: "no-store",
				params: { query: { workspace, q, size: "10" } },
			})
		).data,
	);
	return {
		more: !!result.next,
		items: result.items.map((x) => ({
			kind: "cohortNav",
			page: "cohorts",
			hash: `cohort=${x.id}`,
			title: x.name,
			detail: `${x.start} – ${x.end}`,
		})),
	};
}
async function published(
	workspace: "admin" | "lead",
	q: string,
	signal: AbortSignal,
): Promise<Batch> {
	const result = contentMatches.parse(
		(
			await api.GET("/api/v1/content/search", {
				params: { query: { workspace, q } },
				signal,
				cache: "no-store",
			})
		).data,
	);
	return {
		more: result.more,
		items: result.items.map((x) => ({
			kind:
				x.kind === "project"
					? "projectNav"
					: x.kind === "lesson"
						? "lessonNav"
						: "courseNav",
			page: "content",
			hash:
				x.kind === "project"
					? new URLSearchParams({
							briefs: x.program,
							version: x.version,
						}).toString()
					: new URLSearchParams({
							program: x.program,
							track: x.track ?? "",
							version: x.version,
							[x.kind]: x.id,
						}).toString(),
			title: x.title,
			detail: `${x.context} · v${x.revision}`,
		})),
	};
}
export async function lookup(
	role: Role,
	account: string,
	q: string,
	signal: AbortSignal,
) {
	const jobs: Promise<Batch>[] = [];
	if (role === "learner") jobs.push(...(await learning(account, q, signal)));
	if (role === "admin" || role === "lead" || role === "mentor") {
		jobs.push(learners(role, q, signal), searchTeams(role, q, signal));
		if (role !== "mentor")
			jobs.push(cohorts(role, q, signal), published(role, q, signal));
	}
	const responses = await Promise.allSettled(jobs);
	const batches = responses.flatMap((r) =>
		r.status === "fulfilled" ? [r.value] : [],
	);
	return {
		items: batches.flatMap((r) => r.items),
		more: batches.some((r) => r.more),
		failed: responses.length !== batches.length,
	};
}
