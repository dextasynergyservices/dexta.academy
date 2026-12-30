import {
	type ProjectPage,
	type ProjectVersion,
	projectBrief,
	projectPage,
	projectVersion,
} from "@dexta/pkg-contracts";
import { Link, useBlocker } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { askDiscard } from "@/components/ui/discard";
import { api } from "@/lib/api";
import { CursorPager, usePageSize } from "../pagination";
import "./briefs.css";

import { Assign } from "./assign";
import { BriefForm, type Editing } from "./brief-form";
export function Briefs({
	program,
	version,
}: {
	program: string;
	version?: string;
}) {
	const { t } = useTranslation("content");
	const [archived, showArchived] = useState(false);
	const [page, setPage] = useState<ProjectPage>();
	const archiveCount = page?.archived ?? 0;
	const items = page?.items ?? [];
	const [size, resize] = usePageSize();
	const [history, move] = useState<string[]>([]);
	const [editing, edit] = useState<Editing>();
	const [discard, deleting] = useState(false);
	const [reason, explain] = useState("");
	const [pending, confirm] = useState<ProjectVersion>();
	const [busy, wait] = useState(false);
	const [dirty, mark] = useState(false);
	const [error, fail] = useState<
		| "briefError"
		| "briefInvalid"
		| "briefDenied"
		| "briefConflict"
		| "briefOffline"
	>();
	const [notice, notify] = useState<
		"saved" | "published" | "retired" | "discarded"
	>();
	useBlocker({
		disabled: !dirty,
		enableBeforeUnload: dirty,
		shouldBlockFn: async () => !(await askDiscard()),
	});
	const problem = useCallback((status?: number) => {
		fail(
			!navigator.onLine
				? "briefOffline"
				: status === 403 || status === 404
					? "briefDenied"
					: status === 409
						? "briefConflict"
						: status === 422
							? "briefInvalid"
							: "briefError",
		);
	}, []);
	useEffect(() => {
		const ctrl = new AbortController();
		fail(undefined);
		setPage(undefined);
		api
			.GET("/api/v1/projects", {
				params: {
					query: {
						program,
						version,
						archive: archived ? "all" : "active",
						size,
						after: history.at(-1),
					},
				},
				signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				if (!r.data) return problem(r.response.status);
				const data = projectPage.parse(r.data);
				setPage(data);
				const picked = data.items.find(
					(x) => x.id === version && x.state === "published",
				);
				if (picked) edit({ id: picked.id, original: picked });
			})
			.catch(() => {
				if (!ctrl.signal.aborted) problem();
			});
		return () => ctrl.abort();
	}, [program, archived, size, history, problem, version]);
	function open(next?: Editing) {
		edit(next);
		mark(false);
		fail(undefined);
		notify(undefined);
	}
	async function save(raw: unknown) {
		if (!editing || busy) return;
		const body = projectBrief.safeParse(raw);
		if (!body.success) return fail("briefInvalid");
		wait(true);
		fail(undefined);
		try {
			const result = await api.POST("/api/v1/projects", {
				body: {
					id: editing.id,
					program,
					revision: editing.clone ? 0 : (editing.original?.revision ?? 0),
					source: editing.clone ? editing.original?.id : undefined,
					body: body.data,
				},
				signal: AbortSignal.timeout(15000),
			});
			if (!result.data) return problem(result.response.status);
			const original = projectVersion.parse(result.data);
			open({ id: original.id, original });
			notify("saved");
			setPage(
				(prev) =>
					prev && {
						...prev,
						items: [
							original,
							...prev.items.filter((item) => item.id !== original.id),
						],
					},
			);
		} catch {
			problem();
		} finally {
			wait(false);
		}
	}
	async function transition() {
		if (!pending || busy) return;
		const action = pending.state === "draft" ? "publish" : "retire";
		wait(true);
		fail(undefined);
		try {
			if (discard) {
				const r = await api.POST("/api/v1/projects/{id}/discard", {
					params: { path: { id: pending.id } },
					body: { program, revision: pending.revision, reason },
					signal: AbortSignal.timeout(15000),
				});
				if (!r.data) return problem(r.response.status);
				confirm(undefined);
				open();
				move([]);
				notify("discarded");
				return;
			}
			const result = await api.POST("/api/v1/projects/{id}/state", {
				params: { path: { id: pending.id } },
				body: { program, revision: pending.revision, action },
				signal: AbortSignal.timeout(15000),
			});
			if (!result.data) return problem(result.response.status);
			const next = projectVersion.parse(result.data);
			setPage(
				(prev) =>
					prev && {
						...prev,
						items: prev.items.map((item) =>
							item.id === next.id ? next : item,
						),
					},
			);
			confirm(undefined);
			open();
			notify(action === "publish" ? "published" : "retired");
		} catch {
			problem();
		} finally {
			wait(false);
		}
	}
	const current = editing?.original;
	const issue = error && <p role="alert">{t(error)}</p>;
	return (
		<section className="flow catalogue author project-briefs">
			<div className="cat-head">
				<div className="cat-title">
					<Link to="." className="cat-back" hash={`program=${program}`}>
						<ArrowLeft size={16} />
						{t("title")}
					</Link>
					<h1>{t("briefs")}</h1>
					<p>{t("briefIntro")}</p>
				</div>
				{page && !editing && page.rubrics.length > 0 && (
					<button
						type="button"
						className="action"
						onClick={() => open({ id: crypto.randomUUID() })}
					>
						<Plus size={16} />
						{t("new")}
					</button>
				)}
			</div>
			{version && (
				<Link className="cat-back" to="." hash={`briefs=${program}`}>
					{t("briefs")}
				</Link>
			)}
			{!pending && issue}
			{!page ? (
				error ? (
					<button type="button" onClick={() => move([...history])}>
						{t("briefRetry")}
					</button>
				) : (
					<div role="status" className="brief-loading">
						{t("briefLoading")}
					</div>
				)
			) : editing ? (
				<>
					<div className="cat-head">
						<button
							className="cat-back"
							type="button"
							disabled={busy}
							onClick={async () => {
								if (!dirty || (await askDiscard())) open();
							}}
						>
							<ArrowLeft size={16} />
							{t("back")}
						</button>
						{current && !editing.clone && (
							<span className="list-pill">
								{t(current.state)} · v{current.version}
							</span>
						)}
					</div>
					<BriefForm
						key={editing.id}
						page={page}
						editing={editing}
						busy={busy}
						onEdit={() => {
							mark(true);
							notify(undefined);
						}}
						save={save}
					/>
					{current?.state === "published" && !editing.clone && (
						<p>{t("publishedHint")}</p>
					)}
					<div className="cat-actions">
						{current?.state === "draft" && !editing.clone && (
							<button
								className="draft-delete"
								type="button"
								disabled={busy}
								onClick={() => {
									fail(undefined);
									explain("");
									deleting(true);
									confirm(current);
								}}
							>
								{t("discard")}
							</button>
						)}
						{current?.state === "published" && !editing.clone && (
							<Assign program={program} version={current} />
						)}
						{current && !editing.clone && current.state !== "draft" && (
							<button
								type="button"
								className="action"
								onClick={() =>
									open({
										original: current,
										id: crypto.randomUUID(),
										clone: true,
									})
								}
							>
								{t(current.state === "published" ? "editVersion" : "clone")}
							</button>
						)}
						{current &&
							!editing.clone &&
							!dirty &&
							current.state !== "retired" && (
								<button
									type="button"
									disabled={busy}
									onClick={() => {
										fail(undefined);
										deleting(false);
										confirm(current);
									}}
								>
									{t(current.state === "draft" ? "publish" : "archiveVersion")}
								</button>
							)}
					</div>
				</>
			) : (
				<>
					{!page.rubrics.length && <p>{t("briefRubricHint")}</p>}
					{archiveCount > 0 && (
						<label className="cat-actions">
							<input
								type="checkbox"
								checked={archived}
								onChange={(e) => {
									move([]);
									showArchived(e.target.checked);
								}}
							/>
							{t("showBriefArchive", { count: archiveCount })}
						</label>
					)}
					{!items.length ? (
						<p>{t("empty")}</p>
					) : (
						<div className="dashboard-list">
							{items.map((item) => (
								<button
									type="button"
									key={item.id}
									onClick={() => open({ id: item.id, original: item })}
									className="brief-line"
								>
									<span>
										<strong>{item.body.title}</strong>
										<small>
											v{item.version} ·{" "}
											{item.body.tracks
												.map(
													(id) =>
														page.tracks.find((track) => track.id === id)
															?.title ?? t("retired"),
												)
												.join(" · ")}
										</small>
									</span>
									<span className="list-pill">{t(item.state)}</span>
									<ChevronRight size={16} />
								</button>
							))}
						</div>
					)}
					<CursorPager
						history={history}
						move={move}
						size={size}
						resize={resize}
						next={page.next}
					/>
				</>
			)}
			{notice && <p role="status">{t(notice)}</p>}
			<Dialog
				open={!!pending}
				onOpenChange={(show) => {
					if (!show && !busy) {
						confirm(undefined);
						fail(undefined);
					}
				}}
			>
				<DialogContent>
					<DialogTitle>
						{t(
							discard
								? "discard"
								: pending?.state === "draft"
									? "publish"
									: "archiveVersion",
						)}{" "}
						· {pending?.body.title}
					</DialogTitle>
					<p>
						{t(
							discard
								? "discardHint"
								: pending?.state === "draft"
									? "briefPublish"
									: "archiveHint",
						)}
					</p>
					{discard && (
						<label className="flow">
							{t("reason")}
							<textarea
								maxLength={500}
								required
								value={reason}
								onChange={(e) => explain(e.target.value)}
							/>
						</label>
					)}
					{issue}
					<button
						className="action"
						type="button"
						disabled={busy || (discard && reason.trim().length < 3)}
						onClick={transition}
					>
						{t("confirm")}
					</button>
				</DialogContent>
			</Dialog>
		</section>
	);
}
