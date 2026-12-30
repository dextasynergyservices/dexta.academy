import { useNavigate } from "@tanstack/react-router";
import {
	ArrowLeftRight,
	Bell,
	BookOpen,
	ChevronRight,
	FileText,
	type LucideIcon,
	Plus,
	Search,
	SlidersHorizontal,
	UserPlus,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Member } from "../identity/client";
import {
	address,
	icons,
	navKey,
	type Page,
	pages,
	type Role,
} from "./navigation";
import { includesText, lookup } from "./search";

type Result = Awaited<ReturnType<typeof lookup>>;
type Command = {
	key: string;
	title: string;
	detail: string;
	Icon: LucideIcon;
	run: () => void;
	count?: number;
};
export function Palette({
	role,
	member,
	offline,
	reset,
	preferences,
	notifications,
	switchRole,
	pending,
	unread,
}: {
	role: Role;
	member?: Member;
	offline: boolean;
	reset: () => void;
	preferences: () => void;
	notifications: () => void;
	switchRole?: () => void;
	pending?: number;
	unread: number;
}) {
	const { t } = useTranslation("shell");
	const [input, set] = useState("");
	const [index, highlight] = useState(0);
	const [attempt, retry] = useState(0);
	const [result, save] = useState<Result & { q: string }>();
	const q = input.trim();
	const enabled =
		!!member &&
		!offline &&
		q.length >= 2 &&
		role !== "talent" &&
		role !== "evaluator";
	const data = enabled && result?.q === q ? result : undefined;
	const navigate = useNavigate();
	const id = useId();
	const box = useRef<HTMLInputElement>(null);
	useEffect(() => {
		box.current?.focus();
	}, []);
	useEffect(() => {
		save(undefined);
		if (!enabled || !member) return;
		const ctrl = new AbortController();
		const timer = setTimeout(
			() => {
				lookup(
					role,
					member.id,
					q,
					AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]),
				)
					.then((r) => {
						if (!ctrl.signal.aborted) save({ ...r, q });
					})
					.catch(() => {
						if (!ctrl.signal.aborted)
							save({ q, items: [], failed: true, more: false });
					});
			},
			attempt ? 0 : 300,
		);
		return () => {
			clearTimeout(timer);
			ctrl.abort();
		};
	}, [q, enabled, member, role, attempt]);
	function go(page: Page, hash = "") {
		return () => {
			reset();
			void navigate({ to: address(role, page), hash });
		};
	}
	const actions: Command[] = [];
	function action(
		title: string,
		Icon: LucideIcon,
		run: () => void,
		count?: number,
	) {
		if (includesText(title, q))
			actions.push({
				key: `action-${title}`,
				title,
				detail: t("actionNav"),
				Icon,
				run,
				count,
			});
	}
	if (member) {
		if (role === "admin")
			action(t("inviteUser"), UserPlus, go("access", "invite"));
		if (role === "lead" || role === "admin")
			action(t("addCohort"), Plus, go("cohorts", "cohort=new"));
		action(t("notifications"), Bell, notifications, unread);
		if (switchRole) action(t("switchWorkspace"), ArrowLeftRight, switchRole);
	}
	action(t("preferences"), SlidersHorizontal, preferences);
	const destinations: Command[] = pages(role).flatMap((page) => {
		const title = t(member ? navKey(role, page) : page);
		return includesText(`${title} ${t(page)}`, q)
			? [
					{
						title,
						key: page,
						detail: t("pageNav"),
						Icon: icons[page],
						run: go(page),
						count:
							page === "reviews" || page === "candidates" ? pending : undefined,
					},
				]
			: [];
	});
	const records: Command[] = (data?.items ?? []).map((m) => ({
		key: m.hash,
		title: m.title,
		detail: `${t(m.kind)} · ${m.detail}`,
		Icon:
			m.kind === "lessonNav"
				? FileText
				: m.kind === "courseNav"
					? BookOpen
					: icons[m.page],
		run: go(m.page, m.hash),
	}));
	const rows = [...destinations, ...actions, ...records];
	const current = Math.min(index, Math.max(0, rows.length - 1));
	useEffect(() => {
		document.getElementById(id + current)?.scrollIntoView({ block: "nearest" });
	}, [current, id]);
	const waiting = enabled && !data;
	return (
		<div className="palette">
			<div className="palette-query">
				<Search size={18} aria-hidden />
				<input
					ref={box}
					role="combobox"
					aria-expanded="true"
					aria-autocomplete="list"
					aria-controls={id}
					aria-activedescendant={rows.length ? id + current : undefined}
					autoComplete="off"
					maxLength={100}
					value={input}
					aria-label={t("findWorkspace")}
					placeholder={t("findWorkspace")}
					onChange={(e) => {
						retry(0);
						set(e.target.value);
						highlight(0);
					}}
					onKeyDown={(e) => {
						if (e.nativeEvent.isComposing || !rows.length) return;
						if (e.key === "ArrowUp" || e.key === "ArrowDown") {
							e.preventDefault();
							highlight(
								(current + (e.key === "ArrowDown" ? 1 : -1) + rows.length) %
									rows.length,
							);
						}
						if (e.key === "Enter") {
							e.preventDefault();
							rows[current]?.run();
						}
					}}
				/>
				<kbd>Esc</kbd>
			</div>
			{member && role === "learner" && <small>{t("activePathNav")}</small>}
			<div
				id={id}
				role="listbox"
				aria-label={t("findWorkspace")}
				className="palette-results"
			>
				{rows.map(({ key, Icon, title, detail, run, count }, i) => (
					<div
						role="option"
						key={key}
						tabIndex={-1}
						onMouseDown={(e) => e.preventDefault()}
						id={id + i}
						aria-selected={i === current}
						onMouseMove={() => highlight(i)}
						onClick={run}
						onKeyDown={(e) => {
							if (e.key === "Enter") run();
						}}
					>
						<Icon aria-hidden size={19} />
						<span>
							<strong>{title}</strong>
							<small>{detail}</small>
						</span>
						{!!count && <span className="nav-count">{count}</span>}
						<ChevronRight aria-hidden size={15} />
					</div>
				))}
			</div>
			<small role="status">
				{waiting
					? t("loading")
					: offline
						? t("offline")
						: data?.failed
							? t("partialNav")
							: data?.more
								? t("refineNav")
								: !rows.length
									? t("emptyNav")
									: t(rows.length === 1 ? "oneResultNav" : "resultNav", {
											count: rows.length,
										})}
			</small>
			{data?.failed && (
				<button type="button" onClick={() => retry((n) => n + 1)}>
					{t("retry")}
				</button>
			)}
		</div>
	);
}
