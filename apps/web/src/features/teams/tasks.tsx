import {
	canTransition,
	type TeamSpace,
	type TeamTask,
	taskStatus,
} from "@dexta/pkg-contracts";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { StatusLabel } from "@/components/ui/status-label";
import { api } from "@/lib/api";
import { ActiveFilters, SortLabel, useChoice } from "../list-tools";
import { useLocalPage } from "../pagination";
import { useWrite } from "./data";

export function Tasks({
	space,
	reload,
	date,
}: {
	space: TeamSpace;
	reload: () => void;
	date: (s: string) => string;
}) {
	const { t, i18n } = useTranslation("teams");
	const { t: s } = useTranslation("shell");
	const [editing, edit] = useState<TeamTask | "new">();
	const [query, search] = useState("");
	const [filter, select] = useChoice(
		"taskStatus",
		["", ...taskStatus.options] as const,
		"",
	);
	const [order, sort] = useState("");
	const [descending, reverse] = useState(false);
	const columns = ["title", "owner", "when", "status"] as const;
	const needle = query.trim().toLocaleLowerCase(i18n.language);
	const rows = space.tasks.filter(
		(task) =>
			(!filter || task.status === filter) &&
			[task.title, task.ownerName].some((value) =>
				value.toLocaleLowerCase(i18n.language).includes(needle),
			),
	);
	const value = (item: TeamTask) =>
		order === "owner"
			? item.ownerName
			: order === "status"
				? t(item.status)
				: item.title;
	if (order)
		rows.sort(
			(a, b) =>
				(descending ? -1 : 1) *
				(order === "when"
					? Date.parse(a.due) - Date.parse(b.due)
					: value(a).localeCompare(value(b), i18n.language, { numeric: true })),
		);
	const pager = useLocalPage(
		rows,
		JSON.stringify([space.id, filter, order, descending, needle]),
	);
	const active = space.status === "open";
	const complete = (list: TeamTask[]) =>
		list.filter((x) => x.status === "done").length;
	return (
		<>
			<section className="panel flow team-milestones">
				<h2>{t("milestones")}</h2>
				<p>
					{t("progress", {
						count: complete(space.tasks),
						total: space.tasks.length,
					})}
				</p>
				{space.milestones.map((m) => {
					const items = space.tasks.filter((x) => x.milestone === m.id);
					const done = complete(items);
					const status = items.some((i) => i.status === "blocked")
						? "blocked"
						: !items.length || items.every((i) => i.status === "todo")
							? "todo"
							: done === items.length
								? "done"
								: "doing";
					return (
						<div key={m.id} className="tm-bar" data-step={status}>
							<strong>{m.title}</strong>
							<span className="list-pill" data-status={status}>
								{t(status)} · {done}/{items.length}
							</span>
						</div>
					);
				})}
			</section>
			<section className="panel flow">
				<div className="tm-bar">
					<h2>{t("tasks")}</h2>
					{active && (
						<button
							type="button"
							className="action"
							onClick={() => edit("new")}
						>
							<Plus size={16} aria-hidden />
							{t("add")}
						</button>
					)}
				</div>
				{!space.tasks.length ? (
					<p>{t("noTasks")}</p>
				) : (
					<>
						<div className="task-tools">
							<input
								type="search"
								value={query}
								onChange={(e) => search(e.target.value)}
								aria-label={t("searchTasks")}
								placeholder={t("searchTasks")}
							/>
							<select
								value={filter}
								aria-label={t("status")}
								onChange={(e) =>
									select(taskStatus.safeParse(e.target.value).data ?? "")
								}
							>
								<option value="">{t("allTasks")}</option>
								{taskStatus.options.map((k) => (
									<option key={k} value={k}>
										{t(k)}
									</option>
								))}
							</select>
							<select
								value={order}
								aria-label={t("sortTasks")}
								onChange={(e) => sort(e.target.value)}
							>
								<option value="">{t("sortTasks")}</option>
								{columns.map((k) => (
									<option key={k} value={k}>
										{t(k)}
									</option>
								))}
							</select>
							<button
								type="button"
								aria-label={t("descending")}
								aria-pressed={descending}
								disabled={!order}
								onClick={() => reverse(!descending)}
							>
								{descending ? <ArrowDown size={17} /> : <ArrowUp size={17} />}
							</button>
						</div>
						<ActiveFilters
							items={[
								query && {
									id: "query",
									label: query,
									remove: () => search(""),
								},
								filter && { label: t(filter), remove: () => select("") },
							]}
						/>
						{!rows.length ? (
							<p role="status">{s("noChoices")}</p>
						) : (
							<table aria-label={t("tasks")}>
								<thead>
									<tr>
										{columns.map((k) => (
											<th
												key={k}
												scope="col"
												aria-sort={
													order === k
														? descending
															? "descending"
															: "ascending"
														: undefined
												}
											>
												<SortLabel
													label={t(k)}
													direction={
														order === k
															? descending
																? "desc"
																: "asc"
															: undefined
													}
													change={() => {
														sort(k);
														reverse(order === k && !descending);
													}}
												/>
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{pager.rows?.map((x) => (
										<tr key={x.id}>
											<td>
												<strong>{x.title}</strong>
												<small>
													{
														space.milestones.find((m) => m.id === x.milestone)
															?.title
													}
												</small>
												{x.resource && (
													<a
														href={x.resource}
														target="_blank"
														rel="noopener noreferrer"
													>
														{t("asset")}
													</a>
												)}
											</td>
											<td data-label={t("owner")}>{x.ownerName}</td>
											<td data-label={t("when")}>{date(x.due)}</td>
											<td>
												<StatusLabel
													tone={
														x.status === "blocked"
															? "error"
															: x.status === "doing"
																? "info"
																: x.status === "done"
																	? "success"
																	: "neutral"
													}
												>
													{t(x.status)}
												</StatusLabel>
												{x.blocker && <p>{x.blocker}</p>}
												{active &&
													(x.status !== "done" ||
														space.viewer === "mentor") && (
														<button
															className="tm-link"
															type="button"
															onClick={() => edit(x)}
														>
															{t(x.status === "done" ? "reopen" : "update")}
														</button>
													)}
											</td>
										</tr>
									))}
								</tbody>
							</table>
						)}
					</>
				)}
				{pager.controls}
			</section>
			{editing && (
				<TaskDialog
					task={editing === "new" ? undefined : editing}
					space={space}
					close={() => edit(undefined)}
					save={() => {
						edit(undefined);
						reload();
					}}
				/>
			)}
		</>
	);
}
function TaskDialog({
	task,
	space,
	close,
	save,
}: {
	task?: TeamTask;
	space: TeamSpace;
	close: () => void;
	save: () => void;
}) {
	const { t } = useTranslation("teams");
	const write = useWrite(save);
	const [id] = useState(() => crypto.randomUUID());
	const choices = taskStatus.options.filter(
		(next) =>
			task && canTransition(task.status, next, space.viewer === "mentor"),
	);
	const [status, set] = useState(choices[0]);
	const action = task ? "update" : "add";
	return (
		<Dialog
			open
			onOpenChange={(o) => {
				if (!o) close();
			}}
		>
			<DialogContent>
				<DialogTitle>{t(action)}</DialogTitle>
				<form
					className="tm flow"
					onSubmit={(e) => {
						e.preventDefault();
						const values = new FormData(e.currentTarget);
						const get = (k: string) => String(values.get(k) ?? "");
						const signal = AbortSignal.timeout(12000);
						void write.send(() =>
							task
								? api.PATCH("/api/v1/tasks/{id}", {
										params: { path: { id: task.id } },
										body: {
											revision: task.revision,
											status,
											reason: get("reason"),
										},
										signal,
									})
								: api.POST("/api/v1/teams/{id}/tasks", {
										params: { path: { id: space.id } },
										body: {
											id,
											title: get("title"),
											owner: get("owner"),
											resource: get("resource"),
											milestone: get("milestone") || null,
											due: new Date(`${get("due")}+01:00`).toISOString(),
										},
										signal,
									}),
						);
					}}
				>
					{task ? (
						<>
							<strong>{task.title}</strong>
							<label>
								{t("status")}
								<select
									value={status}
									onChange={(e) => set(taskStatus.parse(e.target.value))}
								>
									{choices.map((x) => (
										<option key={x} value={x}>
											{t(x)}
										</option>
									))}
								</select>
							</label>
							<label>
								{t("why")}
								<textarea
									name="reason"
									maxLength={500}
									minLength={3}
									required={status === "blocked" || task.status === "done"}
								/>
							</label>
						</>
					) : (
						<>
							<label>
								{t("title")}
								<input required name="title" maxLength={160} />
							</label>
							<ChoiceField label={t("owner")} required name="owner">
								<option value="">{t("choose")}</option>
								{space.members
									.filter((m) => m.active)
									.map((m) => (
										<option key={m.enrollment} value={m.enrollment}>
											{m.name}
										</option>
									))}
							</ChoiceField>
							<ChoiceField label={t("milestone")} name="milestone">
								<option value="">{t("general")}</option>
								{space.milestones.map((m) => (
									<option key={m.id} value={m.id}>
										{m.title}
									</option>
								))}
							</ChoiceField>
							<label>
								{t("when")}
								<input required type="datetime-local" name="due" />
							</label>
							<label>
								{t("resource")}
								<input
									type="url"
									name="resource"
									maxLength={1500}
									pattern="https://.*"
								/>
							</label>
						</>
					)}
					{write.error}
					<button
						type="submit"
						aria-busy={write.busy}
						disabled={write.busy}
						className="action"
					>
						{t(write.busy ? "saving" : action)}
					</button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
