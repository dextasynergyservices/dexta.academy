import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, X } from "lucide-react";
import {
	createContext,
	type ReactNode,
	useContext,
	useLayoutEffect,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { persist, preference } from "@/i18n";
import "./list-tools.css";

type Snapshot = { search: string; history: string[]; top: number };
export const ListMemory = createContext<Map<string, Snapshot> | null>(null);
export function useDirectory(key: string) {
	const memory = useContext(ListMemory);
	const [snapshot] = useState(
		() => memory?.get(key) ?? { search: "", history: [], top: 0 },
	);
	const [search, set] = useState(snapshot.search);
	const [history, move] = useState(snapshot.history);
	useLayoutEffect(() => {
		snapshot.search = search;
		snapshot.history = history;
		memory?.set(key, snapshot);
	}, [memory, key, snapshot, search, history]);
	return { search, set, history, move, snapshot };
}
export function useRestoreList(snapshot: Snapshot, ready: boolean) {
	useLayoutEffect(() => {
		if (!ready) return;
		if (snapshot.top)
			window.scrollTo({ top: snapshot.top, behavior: "instant" });
		const save = () => {
			snapshot.top = window.scrollY;
		};
		window.addEventListener("scroll", save, { passive: true });
		return () => window.removeEventListener("scroll", save);
	}, [ready, snapshot]);
}
export const ListOwner = createContext("");
// Only allowlisted presentation choices persist. Searches and record IDs stay in memory.
export function useChoice<T extends string>(
	key: string,
	values: readonly T[],
	fallback: T,
) {
	const owner = useContext(ListOwner);
	const storage = `lists.${owner}.${key}`;
	const [value, set] = useState<T>(() => {
		const stored = owner ? preference(storage) : null;
		return values.find((v) => v === stored) ?? fallback;
	});
	return [
		value,
		(next: T) => {
			set(next);
			if (owner)
				try {
					persist(storage, next);
				} catch {
					/* Storage can be unavailable in private browsing. */
				}
		},
	] as const;
}

export function useReturnScroll(detail: boolean, ready = true) {
	const [position] = useState(() => ({ top: 0, returning: false }));
	useLayoutEffect(() => {
		if (detail) {
			position.returning = true;
			return;
		}
		if (!ready) return;
		if (position.returning) {
			window.scrollTo({ top: position.top, behavior: "instant" });
			position.returning = false;
		}
		const remember = () => {
			position.top = window.scrollY;
		};
		window.addEventListener("scroll", remember, { passive: true });
		return () => window.removeEventListener("scroll", remember);
	}, [detail, ready, position]);
}

type Chip =
	false | undefined | "" | { id?: string; label: string; remove: () => void };
export function ActiveFilters({
	items,
	children,
}: {
	items: Chip[];
	children?: ReactNode;
}) {
	const { t } = useTranslation("shell");
	const chips = items.filter(
		(x): x is Exclude<Chip, false | undefined | ""> => !!x,
	);
	if (!chips.length && !children) return null;
	return (
		<div className="list-filters">
			{chips.map(({ id, label, remove }) => (
				<button
					type="button"
					key={id ?? label}
					onClick={remove}
					aria-label={t("removeFilter", { label })}
				>
					<span>{label}</span>
					<X size={14} aria-hidden />
				</button>
			))}
			{chips.length > 0 && (
				<button
					className="reset-list"
					type="button"
					onClick={() => {
						for (const chip of chips) chip.remove();
					}}
				>
					{t("clearList")}
				</button>
			)}
			{children}
		</div>
	);
}

export function NameOrder({
	value,
	change,
}: {
	value: "name" | "-name";
	change: (v: "name" | "-name") => void;
}) {
	const { t } = useTranslation("shell");
	return (
		<button
			type="button"
			className="list-option"
			onClick={() => change(value === "name" ? "-name" : "name")}
		>
			{value === "name" ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
			{t(value === "name" ? "nameUp" : "nameDown")}
		</button>
	);
}

export function SortLabel({
	label,
	direction,
	change,
}: {
	label: string;
	direction: "asc" | "desc" | undefined;
	change: () => void;
}) {
	const { t } = useTranslation("shell");
	const Icon =
		direction === "asc"
			? ArrowUp
			: direction === "desc"
				? ArrowDown
				: ArrowUpDown;
	return (
		<button
			type="button"
			className="sort-label"
			data-active={!!direction}
			onClick={change}
			aria-label={t(direction === "asc" ? "descendingNext" : "ascendingNext", {
				label,
			})}
		>
			{label}
			<Icon size={14} aria-hidden />
		</button>
	);
}

export function Columns({
	options,
}: {
	options: { label: string; visible: boolean; toggle: () => void }[];
}) {
	const { t } = useTranslation("shell");
	const [open, set] = useState(false);
	return (
		<Dialog open={open} onOpenChange={set}>
			<button
				type="button"
				className="list-option column-trigger"
				onClick={() => set(true)}
			>
				<Columns3 size={16} />
				{t("visibleColumns")}
			</button>
			<DialogContent>
				<DialogTitle>{t("visibleColumns")}</DialogTitle>
				<div className="column-settings">
					{options.map((o) => (
						<label key={o.label}>
							<input type="checkbox" checked={o.visible} onChange={o.toggle} />
							{o.label}
						</label>
					))}
				</div>
				<button className="action" type="button" onClick={() => set(false)}>
					{t("finishColumns")}
				</button>
			</DialogContent>
		</Dialog>
	);
}
