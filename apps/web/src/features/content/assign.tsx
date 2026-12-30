import {
	type ProjectAssignment,
	type ProjectVersion,
	targets,
} from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";

export function Assign({
	program,
	version,
}: {
	program: string;
	version: ProjectVersion;
}) {
	const { t } = useTranslation("content");
	const { t: l } = useTranslation("learning");
	const [visible, show] = useState(false);
	const [rows, list] = useState<ReturnType<typeof targets.parse>>();
	const [selected, select] = useState("");
	const [plan, preview] = useState<ProjectAssignment>();
	const [busy, wait] = useState(false);
	const [error, fail] = useState<
		"briefError" | "briefConflict" | "badDates" | "briefDenied"
	>();
	const [done, ack] = useState(false);
	const [request, reload] = useState({ cache: "no-store" as const });
	const recipient = rows?.find((r) => r.id === selected);
	useEffect(() => {
		if (!visible) return;
		const ctrl = new AbortController();
		const params = { path: { id: version.id }, query: { program } };
		list(undefined);
		fail(undefined);
		select("");
		preview(undefined);
		ack(false);
		async function recipients() {
			const all: ReturnType<typeof targets.parse> = [];
			let after: string | undefined;
			do {
				const result = await api.GET("/api/v1/projects/{id}/targets", {
					...request,
					params: { ...params, query: { program, after, take: 50 } },
					signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
				});
				if (ctrl.signal.aborted) return;
				const batch = targets.parse(result.data);
				all.push(...batch);
				if (batch.length < 50) break;
				const next = batch.at(-1)?.id;
				if (next === after) throw Error();
				after = next;
			} while (after);
			list(
				all.sort(
					(a, b) =>
						a.cohort.localeCompare(b.cohort) ||
						a.track.localeCompare(b.track) ||
						a.name.localeCompare(b.name),
				),
			);
		}
		void recipients().catch(() => {
			if (!ctrl.signal.aborted) fail("briefError");
		});
		return () => ctrl.abort();
	}, [visible, program, version.id, request]);
	async function commit() {
		if (!plan || busy) return;
		wait(true);
		fail(undefined);
		try {
			const result = await api.POST("/api/v1/assignments", {
				body: plan,
				signal: AbortSignal.timeout(15000),
			});
			if (!result.data)
				return fail(
					result.response.status === 409
						? "briefConflict"
						: result.response.status === 403
							? "briefDenied"
							: "briefError",
				);
			ack(true);
			show(false);
		} catch {
			fail("briefError");
		} finally {
			wait(false);
		}
	}
	return (
		<>
			<button type="button" className="action" onClick={() => show(true)}>
				{t("assignBrief")}
			</button>
			{done && <span role="status">{t("assignedBrief")}</span>}
			<Dialog
				open={visible}
				onOpenChange={(value) => {
					if (!busy) show(value);
				}}
			>
				<DialogContent className="flow project-evidence">
					<DialogTitle>{t("assignBrief")}</DialogTitle>
					<strong>
						{version.body.title} · v{version.version}
					</strong>
					{!rows && !error && <p role="status">{t("briefLoading")}</p>}
					{rows && !rows.length && <p>{t("noRecipients")}</p>}
					{rows && rows.length > 0 && (
						<form
							className="flow"
							onSubmit={(ev) => {
								ev.preventDefault();
								fail(undefined);
								const form = new FormData(ev.currentTarget);
								const date = (name: string) =>
									new Date(`${String(form.get(name))}:00+01:00`).toISOString();
								const opens = date("opens"),
									due = date("due"),
									closes = date("closes");
								if (opens > due || due > closes || opens === closes)
									return fail("badDates");
								preview({
									program,
									id: crypto.randomUUID(),
									version: version.id,
									enrollment: selected,
									mentor: String(form.get("mentor")),
									opens,
									due,
									closes,
									attempts: Number(form.get("attempts")),
									late: form.get("late") === "allow" ? "allow" : "deny",
								});
							}}
						>
							<fieldset className="flow" disabled={!!plan}>
								<ChoiceField
									label={t("recipient")}
									required
									value={selected}
									onChange={(e) => select(e.target.value)}
								>
									<option value="">{t("select")}</option>
									{rows.map((row) => (
										<option key={row.id} value={row.id}>
											{row.name} · {row.cohort} · {row.track}
										</option>
									))}
								</ChoiceField>
								<ChoiceField
									label={t("reviewMentor")}
									name="mentor"
									key={selected}
									required
								>
									<option value="">{t("select")}</option>
									{recipient?.mentors.map((m) => (
										<option key={m.id} value={m.id}>
											{m.name}
										</option>
									))}
								</ChoiceField>
								{recipient && !recipient.mentors.length && (
									<p>{t("noMentor")}</p>
								)}
								{(["opens", "due", "closes"] as const).map((k) => (
									<label key={k}>
										{l(k === "opens" ? "starts" : k)} · WAT
										<input type="datetime-local" required name={k} />
									</label>
								))}
								<label>
									{l("attempts")}
									<input
										type="number"
										name="attempts"
										min={1}
										max={100}
										required
									/>
								</label>
								<label>
									{l("late")}
									<select required name="late">
										<option value="">{t("select")}</option>
										<option value="allow">{l("allow")}</option>
										<option value="deny">{l("deny")}</option>
									</select>
								</label>
							</fieldset>
							{!plan && (
								<button className="action" type="submit">
									{t("checkRelease")}
								</button>
							)}
						</form>
					)}
					{plan && (
						<>
							<p>{t("releaseNotice", { name: recipient?.name })}</p>
							<button
								className="action"
								type="button"
								disabled={busy}
								onClick={commit}
							>
								{t("confirm")}
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={() => preview(undefined)}
							>
								{t("cancel")}
							</button>
						</>
					)}
					{error && <p role="alert">{t(error)}</p>}
					{!rows && error && (
						<button type="button" onClick={() => reload({ cache: "no-store" })}>
							{t("briefRetry")}
						</button>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
