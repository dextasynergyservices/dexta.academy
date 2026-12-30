import { peoplePage } from "@dexta/pkg-contracts";
import {
	ArrowRight,
	BadgeCheck,
	Check,
	Search,
	UserRoundSearch,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { CursorPager } from "../pagination";
import { checked } from "./client";
import "./person-picker.css";

type Page = ReturnType<typeof peoplePage.parse>;
export type Person = Page["rows"][number];

export function Identity({ person }: { person: Person }) {
	const { t } = useTranslation("identity");
	return (
		<>
			<span className="person-avatar" aria-hidden>
				{person.name
					.trim()
					.split(/\s+/)
					.slice(0, 2)
					.map((part) => Array.from(part)[0])
					.join("")
					.toUpperCase()}
			</span>
			<span className="person-copy">
				<strong>
					{person.name}
					<BadgeCheck size={16} aria-label={t("verifiedEmail")} />
				</strong>
				<span>{person.email}</span>
			</span>
			{person.unassigned && (
				<span className="person-status">{t("unassigned")}</span>
			)}
		</>
	);
}

export function PersonPicker({
	scope,
	admin,
	person,
	onPick,
	disabled = false,
}: {
	scope?: string;
	admin: boolean;
	person?: Person;
	onPick: (person?: Person) => void;
	disabled?: boolean;
}) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const [q, search] = useState("");
	const [unassigned, filter] = useState(false);
	const [size, resize] = useState<"10" | "20" | "50">("10");
	const [history, move] = useState<string[]>([]);
	const [retry, reload] = useState(0);
	const [page, setPage] = useState<Page | null>();
	const field = useRef<HTMLInputElement>(null);
	const change = useRef<HTMLButtonElement>(null);
	const after = history.at(-1);
	const pendingFocus = useRef(false);
	useEffect(() => {
		if (!pendingFocus.current) return;
		pendingFocus.current = false;
		(person ? change : field).current?.focus();
	}, [person]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: retry explicitly reloads the same page
	useEffect(() => {
		if (person) return;
		const controller = new AbortController();
		setPage(undefined);
		const timer = setTimeout(
			async () => {
				try {
					const data = peoplePage.parse(
						checked(
							await api.POST("/api/v1/access/people", {
								body: { q: q.trim(), scope, unassigned, size, after },
								signal: AbortSignal.any([
									controller.signal,
									AbortSignal.timeout(10000),
								]),
							}),
						),
					);
					if (!controller.signal.aborted) setPage(data);
				} catch {
					if (!controller.signal.aborted) setPage(null);
				}
			},
			q ? 260 : 0,
		);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [person, q, scope, unassigned, size, after, retry]);
	function choose(value?: Person) {
		pendingFocus.current = true;
		onPick(value);
	}
	function update(value: string) {
		search(value);
		move([]);
		setPage(undefined);
	}
	if (person)
		return (
			<div className="person-pick">
				<div className="person-line chosen">
					<Identity person={person} />
					<button
						ref={change}
						disabled={disabled}
						type="button"
						onClick={() => choose()}
					>
						{t("changePerson")}
					</button>
				</div>
			</div>
		);
	return (
		<section className="person-pick" aria-label={t("findPerson")}>
			<PeopleSearch
				admin={admin}
				q={q}
				update={update}
				unassigned={unassigned}
				filter={filter}
				field={field}
			/>
			<div
				className="people-results"
				aria-live="polite"
				aria-busy={page === undefined}
			>
				{page === undefined ? (
					<div
						className="people-loading"
						role="status"
						aria-label={t("findingPeople")}
					>
						<i />
						<i />
						<i />
					</div>
				) : page === null ? (
					<div className="people-empty" role="alert">
						{navigator.onLine ? t("peopleFailed") : t("peopleOffline")}
						<button type="button" onClick={() => reload((n) => n + 1)}>
							{s("retry")}
						</button>
					</div>
				) : !page.rows.length ? (
					<div className="people-empty">
						<UserRoundSearch size={26} />
						<strong>
							{q
								? t("noMatches")
								: unassigned
									? t("everyoneAssigned")
									: t("noPeople")}
						</strong>
						<span>
							{q
								? t("trySearch")
								: scope
									? t("enrollmentHint")
									: t("verifyFirst")}
						</span>
					</div>
				) : (
					page.rows.map((row) => (
						<button
							type="button"
							className="person-line"
							key={row.id}
							onClick={() => choose(row)}
						>
							<Identity person={row} />
							<ArrowRight size={18} aria-hidden />
						</button>
					))
				)}
			</div>
			{page && (page.next || history.length > 0 || size !== "10") && (
				<CursorPager
					history={history}
					move={move}
					next={page.next}
					size={size}
					resize={resize}
				/>
			)}
		</section>
	);
}

export function PeopleSearch({
	field,
	admin,
	q,
	update,
	unassigned,
	filter,
}: {
	field: React.RefObject<HTMLInputElement | null>;
	admin: boolean;
	q: string;
	update: (value: string) => void;
	unassigned: boolean;
	filter: (value: boolean) => void;
}) {
	const { t } = useTranslation("identity");
	return (
		<>
			<div className="person-find">
				<Search size={19} aria-hidden />
				<input
					type="search"
					autoComplete="off"
					ref={field}
					aria-label={t("findPerson")}
					placeholder={t("findPerson")}
					value={q}
					maxLength={254}
					onChange={(e) => update(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") e.preventDefault();
					}}
				/>
				{q && (
					<button
						type="button"
						aria-label={t("clearPeople")}
						onClick={() => {
							update("");
							field.current?.focus();
						}}
					>
						<X size={17} />
					</button>
				)}
			</div>
			{admin ? (
				<div className="people-filters">
					{[false, true].map((flag) => (
						<button
							key={String(flag)}
							type="button"
							aria-pressed={flag === unassigned}
							onClick={() => {
								if (flag !== unassigned) {
									filter(flag);
									update(q);
								}
							}}
						>
							{flag === unassigned && <Check size={15} />}
							{t(flag ? "unassigned" : "allVerified")}
						</button>
					))}
				</div>
			) : (
				<p className="people-note">{t("scopedPeople")}</p>
			)}
		</>
	);
}
