import {
	type CatalogueItem,
	type CohortDetail,
	type CohortFields,
	type CohortOptions,
	cataloguePage,
	cohortDetail,
	offeringOptions,
	watDay,
} from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { Schedule } from "./schedule";

const steps = ["dates", "offerings", "review"] as const;

export default function Wizard({
	item,
	onSave,
	onClose,
}: {
	item?: CohortDetail;
	onSave: (item: CohortDetail) => void;
	onClose?: () => void;
}) {
	const { t } = useTranslation("cohorts");
	const [program, choose] = useState(item?.programId ?? "");
	const [programs, list] = useState<CatalogueItem[]>([]);
	const [next, more] = useState<string | null>();
	const [options, load] = useState<CohortOptions>();
	const [step, show] = useState(0);
	const [saving, busy] = useState(false);
	const [error, fail] = useState<"error" | "required">();
	const [data, update] = useState<CohortFields>(() => ({
		name: item?.name ?? "",
		start: item?.start ?? "",
		end: item?.end ?? "",
		capacity: item?.capacity ?? 30,
		calendar:
			item?.calendar ??
			[7, 14, 21, 28].map((day) => ({
				day,
				workshop: true,
				label: `${t("workshop")} ${day}`,
			})),
		offerings:
			item?.offerings.map(
				({ trackId, capacity, policyId, curriculumId, mentors }) => ({
					trackId,
					capacity,
					policyId,
					curriculumId,
					mentors,
				}),
			) ?? [],
	}));
	const duration = (id: string) =>
		programs.find((p) => p.id === id)?.durationDays ?? 30;
	const [customCalendar, setCustomCalendar] = useState(false);
	const patch = (values: Partial<CohortFields>) => {
		if (values.calendar && !values.offerings) setCustomCalendar(true);
		update({ ...data, ...values });
		fail(undefined);
	};
	type Offer = CohortFields["offerings"][number];
	function edit(trackId: string, values: Partial<Offer>) {
		patch({
			offerings: data.offerings.map((o) =>
				o.trackId === trackId ? { ...o, ...values } : o,
			),
		});
	}
	const days = (Date.parse(data.end) - Date.parse(data.start)) / 86400000 + 1;
	const [cursor, move] = useState<string>();
	useEffect(() => {
		if (item) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/programs", {
				params: { query: { status: "active", after: cursor } },
				signal: ctrl.signal,
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const page = cataloguePage.parse(r.data);
				list((old) => (cursor ? [...old, ...page.items] : page.items));
				more(page.next);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail("error");
			});
		return () => ctrl.abort();
	}, [cursor, item]);
	useEffect(() => {
		if (!program) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/programs/{id}/offerings", {
				params: { path: { id: program } },
				signal: ctrl.signal,
			})
			.then((r) => {
				if (!ctrl.signal.aborted) load(offeringOptions.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail("error");
			});
		return () => ctrl.abort();
	}, [program]);
	async function advance() {
		if (
			!data.name.trim() ||
			!program ||
			!Number.isFinite(days) ||
			days < 1 ||
			!options ||
			(step > 0 &&
				(!data.offerings.length ||
					data.offerings.some((o) => o.capacity > data.capacity))) ||
			(step === 2 && data.calendar.some((e) => e.day > days))
		)
			return fail("required");
		if (step < 2) {
			show(step + 1);
			return;
		}
		busy(true);
		try {
			const result = item
				? await api.PATCH("/api/v1/cohorts/{id}", {
						params: { path: { id: item.id } },
						body: { ...data, revision: item.revision },
					})
				: await api.POST("/api/v1/cohorts", {
						body: { ...data, programId: program },
					});
			onSave(cohortDetail.parse(result.data));
		} catch {
			fail("error");
		} finally {
			busy(false);
		}
	}
	return (
		<section className="flow catalogue">
			{onClose ? (
				<button type="button" className="cat-back" onClick={onClose}>
					<ArrowLeft size={16} />
					{t("cohorts")}
				</button>
			) : (
				<Link className="cat-back" to="." hash="">
					<ArrowLeft size={16} />
					{t("cohorts")}
				</Link>
			)}
			<div className="cat-title">
				<span className="meta">
					{t("time")} · {step + 1} / 3
				</span>
				<h1>{t(steps[step])}</h1>
			</div>
			<form
				className="flow co-wizard"
				key={step}
				onSubmit={(e) => {
					e.preventDefault();
					void advance();
				}}
			>
				{step === 0 && (
					<section className="panel flow">
						{!item && (
							<>
								<label>
									{t("program")}
									<select
										required
										value={program}
										onChange={(e) => {
											load(undefined);
											choose(e.target.value);
											const length = duration(e.target.value);
											patch({
												offerings: [],
												end: data.start ? watDay(data.start, length) : "",
												calendar: customCalendar
													? data.calendar
													: [7, 14, 21, 28]
															.filter((day) => day <= length)
															.map((day) => ({
																day,
																workshop: true,
																label: `${t("workshop")} ${day}`,
															})),
											});
										}}
									>
										<option value="">{t("select")}</option>
										{programs.map((p) => (
											<option key={p.id} value={p.id}>
												{p.name}
											</option>
										))}
									</select>
								</label>
								{next && (
									<button type="button" onClick={() => move(next)}>
										{t("more")}
									</button>
								)}
							</>
						)}
						<label>
							{t("name")}
							<input
								required
								maxLength={100}
								value={data.name}
								onChange={(e) => patch({ name: e.target.value })}
							/>
						</label>
						<div className="co-grid">
							<label>
								{t("start")}
								<input
									type="date"
									required
									value={data.start}
									onChange={(e) => {
										const start = e.target.value;
										patch({
											start,
											end: start
												? watDay(
														start,
														item && days > 0 ? days : duration(program),
													)
												: "",
										});
									}}
								/>
							</label>
							<label>
								{t("end")}
								<input
									type="date"
									required
									min={data.start}
									value={data.end}
									onChange={(e) => patch({ end: e.target.value })}
								/>
							</label>
							<label>
								{t("capacity")}
								<input
									required
									type="number"
									min={1}
									max={100000}
									value={data.capacity || ""}
									onChange={(e) => patch({ capacity: Number(e.target.value) })}
								/>
							</label>
						</div>
						{days > 0 && (
							<p>
								{t("days", { number: days })} · {t("time")}
							</p>
						)}
					</section>
				)}
				{step === 1 && options && (
					<div className="co-grid">
						{!options.tracks.length && <p>{t("noTracks")}</p>}
						{options.tracks.map((track) => {
							const offer = data.offerings.find((o) => o.trackId === track.id);
							return (
								<section className="panel flow" key={track.id}>
									<label className="co-checkbox">
										<input
											type="checkbox"
											checked={!!offer}
											disabled={item?.offerings.some(
												(o) => o.trackId === track.id,
											)}
											onChange={(e) =>
												patch({
													offerings: e.target.checked
														? [
																...data.offerings,
																{
																	trackId: track.id,
																	capacity: data.capacity,
																	mentors: [],
																	curriculumId: null,
																	policyId: null,
																},
															]
														: data.offerings.filter(
																(o) => o.trackId !== track.id,
															),
												})
											}
										/>
										{track.name}
									</label>
									{offer && (
										<>
											<label>
												{t("capacity")}
												<input
													type="number"
													required
													min={1}
													max={data.capacity}
													value={offer.capacity || ""}
													onChange={(e) =>
														edit(track.id, { capacity: Number(e.target.value) })
													}
												/>
											</label>
											{(["curriculum", "policy"] as const).map((kind) => {
												const entries = track.versions.filter(
													(v) => v.kind === kind,
												);
												const field =
													kind === "policy" ? "policyId" : "curriculumId";
												return (
													<label key={kind}>
														{t(kind)}
														<select
															disabled={!entries.length}
															value={offer[field] ?? ""}
															onChange={(e) =>
																edit(track.id, {
																	[field]: e.target.value || null,
																})
															}
														>
															<option value="">
																{t(entries.length ? "select" : "none")}
															</option>
															{entries.map((v) => (
																<option key={v.id} value={v.id}>
																	v{v.version}
																</option>
															))}
														</select>
													</label>
												);
											})}
											<fieldset className="flow">
												<legend>{t("mentor")}</legend>
												{!options.mentors.length && <p>{t("unassigned")}</p>}
												{options.mentors.map((m) => (
													<label key={m.id} className="co-checkbox">
														<input
															type="checkbox"
															checked={offer.mentors.includes(m.id)}
															onChange={(e) =>
																edit(track.id, {
																	mentors: e.target.checked
																		? [...offer.mentors, m.id]
																		: offer.mentors.filter((id) => id !== m.id),
																})
															}
														/>
														{m.name}
													</label>
												))}
											</fieldset>
										</>
									)}
								</section>
							);
						})}
					</div>
				)}
				{step === 2 && (
					<>
						<section className="panel flow">
							<h2>{data.name}</h2>
							<p>
								{t("summary", { count: data.capacity })} ·{" "}
								{options?.tracks
									.filter((track) =>
										data.offerings.some((o) => track.id === o.trackId),
									)
									.map((track) => track.name)
									.join(", ")}
							</p>
							{data.calendar.map((event, i) => (
								<div className="co-grid" key={i.toString()}>
									<label>
										{t("offset")}
										<input
											required
											type="number"
											min={1}
											max={days}
											value={event.day || ""}
											onChange={(e) =>
												patch({
													calendar: data.calendar.map((x, j) =>
														j === i ? { ...x, day: Number(e.target.value) } : x,
													),
												})
											}
										/>
									</label>
									<label>
										{t("event")}
										<input
											required
											maxLength={120}
											value={event.label}
											onChange={(e) =>
												patch({
													calendar: data.calendar.map((x, j) =>
														j === i ? { ...x, label: e.target.value } : x,
													),
												})
											}
										/>
									</label>
									<button
										type="button"
										onClick={() =>
											patch({
												calendar: data.calendar.filter((_, j) => i !== j),
											})
										}
									>
										{t("remove")}
									</button>
								</div>
							))}
							<button
								type="button"
								onClick={() =>
									patch({
										calendar: [
											...data.calendar,
											{ day: 1, label: t("workshop"), workshop: true },
										],
									})
								}
							>
								{t("add")}
							</button>
						</section>
						<Schedule data={data} />
					</>
				)}
				{error && <p role="alert">{t(error)}</p>}
				<div className="cat-actions">
					{step > 0 && (
						<button
							type="button"
							disabled={saving}
							onClick={() => {
								fail(undefined);
								show(step - 1);
							}}
						>
							{t("previous")}
						</button>
					)}
					<button
						type="submit"
						className="action"
						disabled={saving || !options}
					>
						{t(saving ? "loading" : step === 2 ? "save" : "next")}
					</button>
				</div>
			</form>
		</section>
	);
}
