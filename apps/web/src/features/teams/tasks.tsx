import {
	canTransition,
	type TeamSpace,
	type TeamTask,
	taskStatus,
} from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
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
	const { t } = useTranslation("teams");
	const [editing, edit] = useState<TeamTask | "new">();
	const pager = useLocalPage(space.tasks, space.id);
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
							{t("add")}
						</button>
					)}
				</div>
				{!space.tasks.length ? (
					<p>{t("noTasks")}</p>
				) : (
					<table aria-label={t("tasks")}>
						<thead>
							<tr>
								{(["title", "owner", "when", "status"] as const).map((k) => (
									<th key={k}>{t(k)}</th>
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
									<td>{x.ownerName}</td>
									<td>{date(x.due)}</td>
									<td>
										<span className="list-pill" data-status={x.status}>
											{t(x.status)}
										</span>
										{x.blocker && <p>{x.blocker}</p>}
										{active &&
											(x.status !== "done" || space.viewer === "mentor") && (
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
							<label>
								{t("owner")}
								<select required name="owner">
									<option value="">{t("choose")}</option>
									{space.members
										.filter((m) => m.active)
										.map((m) => (
											<option key={m.enrollment} value={m.enrollment}>
												{m.name}
											</option>
										))}
								</select>
							</label>
							<label>
								{t("milestone")}
								<select name="milestone">
									<option value="">{t("general")}</option>
									{space.milestones.map((m) => (
										<option key={m.id} value={m.id}>
											{m.title}
										</option>
									))}
								</select>
							</label>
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
					<button type="submit" disabled={write.busy} className="action">
						{t(write.busy ? "saving" : action)}
					</button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
