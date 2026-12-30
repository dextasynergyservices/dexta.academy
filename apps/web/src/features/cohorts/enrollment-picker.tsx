import {
	apiError,
	enrollmentPreviewPage,
	enrollmentReceipt,
	type enrollmentSelection,
} from "@dexta/pkg-contracts";
import { useBlocker } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, CheckCheck, UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { ChoiceField } from "@/components/ui/choice-field";
import { askDiscard } from "@/components/ui/discard";
import { api } from "@/lib/api";
import { issue, RequestFailure } from "@/lib/feedback";
import { Identity, PeopleSearch } from "../identity/person-picker";
import { CursorPager } from "../pagination";
import "./enrollment-picker.css";

function selectionError(error: unknown) {
	const key = apiError.safeParse(error).data?.fieldErrors?.selection?.[0];
	return key === "alreadyEnrolled" ||
		key === "trackFull" ||
		key === "cohortFull" ||
		key === "insufficientSeats"
		? key
		: "staleSelection";
}
type Selection = z.infer<typeof enrollmentSelection>;
type Page = z.infer<typeof enrollmentPreviewPage>;
type Props = {
	scopes: { id: string; name: string }[];
	initial: string;
	admin: boolean;
	saving: boolean;
	dirty: (value: boolean) => void;
	busy: (value: boolean) => void;
	onSaved: (scope: string, notice: string) => void;
};
const empty = (scope: string): Selection => ({
	scope,
	filters: [],
	include: [],
	exclude: [],
});

export function EnrollmentPicker({
	scopes,
	initial,
	admin,
	saving,
	dirty,
	busy,
	onSaved,
}: Props) {
	const { t } = useTranslation("cohorts");
	const { t: i } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const [selection, setSelection] = useState(() => empty(initial));
	const { scope, filters, include, exclude } = selection;
	const [q, search] = useState("");
	const [unassigned, filter] = useState(false);
	const [size, resize] = useState<"10" | "20" | "50">("10");
	const [history, move] = useState<string[]>([]);
	const [review, setReview] = useState("");
	const [reason, explain] = useState("");
	const [page, setPage] = useState<Page>();
	const [error, fail] = useState<
		| ReturnType<typeof selectionError>
		| "selectionFailed"
		| "confirmationFailed"
		| "accessChanged"
		| "selectionLimit"
	>();
	const [failure, setFailure] = useState("");
	const [previous, remember] = useState<Selection>();
	const lock = useRef(false);
	const [touched, touch] = useState(false);
	const [pending, wait] = useState(false);
	const [retry, reload] = useState(0);
	const field = useRef<HTMLInputElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const after = history.at(-1);
	const group = scopes.find((item) => item.id === scope)?.name;
	const count = page?.count ?? 0;
	const available = page?.available ?? 0;
	const over = count > available;
	const ready = !!page && !pending && !saving && !error && !failure;
	const hasSelection = !!(filters.length || include.length || exclude.length);
	const modified = hasSelection || !!reason.trim();
	const clearRequired =
		error === "staleSelection" ||
		error === "selectionLimit" ||
		error === "alreadyEnrolled";
	useEffect(() => {
		dirty(modified);
		return () => dirty(false);
	}, [dirty, modified]);
	useBlocker({
		disabled: !modified,
		enableBeforeUnload: modified,
		shouldBlockFn: async () => saving || !(await askDiscard()),
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: retry reloads the same query
	useEffect(() => {
		if (!scope) return;
		const controller = new AbortController();
		wait(true);
		const timer = setTimeout(
			async () => {
				try {
					const result = await api.POST("/api/v1/enrollments/preview", {
						body: {
							selection,
							filter: review
								? { q: "", unassigned: false }
								: { q: q.trim(), unassigned },
							selectedOnly: !!review,
							size,
							after,
						},
						signal: AbortSignal.any([
							controller.signal,
							AbortSignal.timeout(12000),
						]),
					});
					if (controller.signal.aborted) return;
					if (result.response.status === 409)
						return fail(selectionError(result.error));
					if (result.response.status >= 500 || result.response.status === 429)
						throw new RequestFailure(result.response.status);
					if ([401, 403, 404].includes(result.response.status))
						return fail("accessChanged");
					const data = enrollmentPreviewPage.parse(result.data);
					if (review && data.revision !== review) return fail("staleSelection");
					setPage(data);
				} catch (e) {
					if (!controller.signal.aborted) setFailure(s(issue(e)));
				} finally {
					if (!controller.signal.aborted) wait(false);
				}
			},
			q && !review ? 230 : 90,
		);
		return () => {
			controller.abort();
			clearTimeout(timer);
		};
	}, [scope, selection, q, unassigned, size, after, review, retry, s]);
	function resetPage() {
		setFailure("");
		setPage(undefined);
		fail(undefined);
		move([]);
	}
	function change(next: Selection) {
		if (
			next.filters.length > 50 ||
			next.include.length + next.exclude.length > 4000
		) {
			fail("selectionLimit");
			return;
		}
		wait(true);
		fail(undefined);
		remember(undefined);
		setFailure("");
		setSelection(next);
	}
	function toggle(id: string, checked: boolean) {
		const next = {
			...selection,
			include: include.filter((value) => value !== id),
			exclude: exclude.filter((value) => value !== id),
		};
		if (checked) next.include.push(id);
		else if (filters.length) next.exclude.push(id);
		change(next);
	}
	function all() {
		if (!page || !ready) return;
		const term = q.trim();
		const rules = filters.filter(
			(rule) =>
				!(rule.q === term && (rule.unassigned === unassigned || !unassigned)),
		);
		const restored = new Set(page.excludedMatches);
		change({
			...selection,
			filters: [
				...(!term && !unassigned ? [] : rules),
				{ q: term, unassigned },
			],
			exclude: exclude.filter((id) => !restored.has(id)),
		});
	}
	function step(revision: string) {
		resetPage();
		setReview(revision);
		requestAnimationFrame(() => heading.current?.focus());
	}
	async function confirm() {
		if (
			!ready ||
			!review ||
			review !== page?.revision ||
			!count ||
			over ||
			reason.trim().length < 3
		)
			return;
		if (lock.current) return;
		lock.current = true;
		busy(true);
		try {
			const result = await api.POST("/api/v1/enrollments/bulk", {
				body: { selection, revision: review, reason: reason.trim() },
				signal: AbortSignal.timeout(30000),
			});
			if (result.response.status === 409)
				return fail(selectionError(result.error));
			if (result.response.status >= 500 || result.response.status === 429)
				throw new RequestFailure(result.response.status);
			if ([401, 403, 404].includes(result.response.status))
				return fail("accessChanged");
			const receipt = enrollmentReceipt.parse(result.data);
			onSaved(
				scope,
				receipt.count === 1
					? t("addedLearner", { name: page.rows[0]?.name, group })
					: t("addedGroup", { total: receipt.count, group }),
			);
		} catch (e) {
			setFailure(
				e instanceof RequestFailure
					? s(issue(e, true))
					: t("confirmationFailed"),
			);
		} finally {
			lock.current = false;
			busy(false);
		}
	}
	return (
		<div className="enroll-flow">
			{review ? (
				<div className="enroll-review">
					<button type="button" disabled={saving} onClick={() => step("")}>
						<ArrowLeft size={16} />
						{t("editSelection")}
					</button>
					<strong>{group}</strong>
				</div>
			) : (
				<ChoiceField
					label={t("scope")}
					required
					value={scope}
					onChange={async (e) => {
						const next = e.target.value;
						if (next === scope || (modified && !(await askDiscard()))) return;
						remember(undefined);
						touch(false);
						setSelection(empty(next));
						resetPage();
						explain("");
						search("");
						filter(false);
					}}
				>
					<option value="">{t("select")}</option>
					{scopes.map((item) => (
						<option key={item.id} value={item.id}>
							{item.name}
						</option>
					))}
				</ChoiceField>
			)}
			{scope && (
				<>
					<div className="enroll-summary">
						<UsersRound size={20} aria-hidden />
						<h3 tabIndex={-1} ref={heading} aria-live="polite">
							{review
								? t("reviewSelection")
								: t("selectedPeople", { total: page ? count : "…" })}
						</h3>
						{page && <span>{t("seatsLeft", { total: available })}</span>}
					</div>
					<section className="person-pick" aria-label={i("findPerson")}>
						{!review && (
							<PeopleSearch
								field={field}
								admin={admin}
								q={q}
								unassigned={unassigned}
								filter={filter}
								update={(value) => {
									search(value);
									resetPage();
								}}
							/>
						)}
						<div className="enroll-tools">
							{review ? (
								<strong>
									{t("selectedPeople", { total: page ? count : "…" })}
								</strong>
							) : (
								<>
									<button
										type="button"
										disabled={!ready || !page.matching}
										onClick={all}
									>
										<CheckCheck size={17} />
										{t("allMatching", { total: page?.matching ?? 0 })}
									</button>
									{previous && (
										<button
											type="button"
											onClick={() => {
												change(previous);
												resetPage();
											}}
										>
											{s("undo")}
										</button>
									)}
									{hasSelection && (
										<button
											type="button"
											onClick={() => {
												remember(selection);
												setSelection(empty(scope));
												resetPage();
											}}
										>
											{t("clearSelection")}
										</button>
									)}
								</>
							)}
						</div>
						{error || failure ? (
							<div role="alert" className="enroll-error">
								{failure || (error && t(error))}
								{error !== "accessChanged" && (
									<button
										type="button"
										onClick={() => {
											if (clearRequired) {
												setSelection(empty(scope));
												step("");
											} else {
												resetPage();
												reload((n) => n + 1);
											}
										}}
									>
										{clearRequired ? t("clearSelection") : s("retry")}
									</button>
								)}
							</div>
						) : (
							<div
								className="people-results"
								key={after ?? "first"}
								aria-busy={pending}
							>
								{!page ? (
									<div
										className="people-loading"
										role="status"
										aria-label={i("findingPeople")}
									>
										<i />
										<i />
									</div>
								) : !page.rows.length ? (
									<div className="people-empty">
										<strong>
											{q
												? i("noMatches")
												: unassigned
													? i("everyoneAssigned")
													: i("noPeople")}
										</strong>
										<span>{q ? i("trySearch") : i("enrollmentHint")}</span>
									</div>
								) : (
									page.rows.map((row) => {
										const selected =
											include.includes(row.id) ||
											(filters.length > 0 &&
												!exclude.includes(row.id) &&
												row.selected);
										return review ? (
											<div key={row.id} className="person-line">
												<Identity person={row} />
												<CheckCheck size={17} />
											</div>
										) : (
											<label
												key={row.id}
												className="person-line enrollment-option"
												data-selected={selected}
											>
												<Identity person={row} />
												<input
													type="checkbox"
													checked={selected}
													onChange={(e) => toggle(row.id, e.target.checked)}
												/>
											</label>
										);
									})
								)}
							</div>
						)}
						{page &&
							!error &&
							(page.next || history.length > 0 || size !== "10") && (
								<CursorPager
									history={history}
									move={(values) => {
										setPage(undefined);
										move(values);
									}}
									next={page.next}
									size={size}
									resize={resize}
									busy={saving || pending}
								/>
							)}
					</section>
					{page?.full && !error && !failure ? (
						<p className="enroll-error" role="alert">
							{t(page.full)}
						</p>
					) : (
						over &&
						!error &&
						!failure && (
							<p className="enroll-error" role="alert">
								{t("overCapacity", { total: count - available })}
							</p>
						)
					)}
					{review ? (
						<form
							className="flow"
							onSubmit={(event) => {
								event.preventDefault();
								void confirm();
							}}
						>
							<label>
								{t("reason")}
								<textarea
									name="reason"
									onBlur={() => touch(true)}
									aria-invalid={touched && reason.trim().length < 3}
									aria-describedby="enroll-reason-hint"
									value={reason}
									onChange={(e) => explain(e.target.value)}
									required
									minLength={3}
									maxLength={500}
									disabled={saving}
								/>
							</label>
							<small
								id="enroll-reason-hint"
								className={
									touched && reason.trim().length < 3
										? "field-hint-error"
										: undefined
								}
							>
								{t("reasonHint")}
							</small>
							{saving && <progress aria-label={t("enrolling")} />}
							<div className="dialog-actions">
								<button
									type="submit"
									aria-busy={saving}
									className="action"
									disabled={
										!ready || !count || over || reason.trim().length < 3
									}
								>
									{saving
										? t("enrolling")
										: t("confirmEnroll", { total: count })}
								</button>
							</div>
						</form>
					) : (
						<button
							type="button"
							className="action"
							disabled={!ready || !count || over}
							onClick={() => step(page?.revision ?? "")}
						>
							{t("reviewCount", { total: count })}
							<ArrowRight size={17} />
						</button>
					)}
				</>
			)}
		</div>
	);
}
