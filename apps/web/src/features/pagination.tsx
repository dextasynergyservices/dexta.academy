import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useChoice } from "./list-tools";
import "./pagination.css";

type Size = "10" | "20" | "50";
export function usePageSize() {
	return useChoice<Size>("size", ["10", "20", "50"], "20");
}

type Props = {
	index: number;
	size: Size;
	resize: (size: Size) => void;
	previous: () => void;
	next: () => void;
	more: boolean;
	busy?: boolean;
	total?: number;
};
export function Pagination({
	index,
	size,
	resize,
	previous,
	next,
	more,
	busy,
	total,
}: Props) {
	const { t } = useTranslation("shell");
	return (
		<nav className="list-pager" aria-label={t("listNavigation")}>
			<label>
				{t("rowsPerPage")}
				<select
					value={size}
					disabled={busy}
					onChange={(e) => {
						const value = e.target.value;
						if (value === "10" || value === "20" || value === "50")
							resize(value);
					}}
				>
					{[10, 20, 50].map((n) => (
						<option key={n}>{n}</option>
					))}
				</select>
			</label>
			<div>
				<button
					type="button"
					aria-label={t("pagePrevious")}
					disabled={busy || !index}
					onClick={previous}
				>
					<ChevronLeft size={17} aria-hidden />
					<span>{t("pagePrevious")}</span>
				</button>
				<small aria-live="polite" aria-atomic="true">
					{t("pageCurrent", { number: index + 1 })}
					{total ? ` / ${total}` : null}
				</small>
				<button
					type="button"
					aria-label={t("pageNext")}
					disabled={busy || !more}
					onClick={next}
				>
					<span>{t("pageNext")}</span>
					<ChevronRight size={17} aria-hidden />
				</button>
			</div>
		</nav>
	);
}
export function CursorPager({
	history,
	move,
	next,
	size,
	resize,
	busy,
}: {
	history: string[];
	move: (values: string[]) => void;
	next?: string | null;
	size: Size;
	resize: (size: Size) => void;
	busy?: boolean;
}) {
	return (
		<Pagination
			size={size}
			resize={(s) => {
				resize(s);
				move([]);
			}}
			busy={busy}
			index={history.length}
			previous={() => move(history.slice(0, -1))}
			more={!!next}
			next={() => {
				if (next) move([...history, next]);
			}}
		/>
	);
}

// Array endpoints accept a bounded look-ahead. Only displayed IDs become cursors.
export function useListWindow(scope = "") {
	const [size, resize] = usePageSize();
	const [saved, save] = useState<{ scope: string; history: string[] }>({
		scope,
		history: [],
	});
	const history = scope === saved.scope ? saved.history : [];
	const move = (values: string[]) => save({ scope, history: values });
	const count = Number(size);
	const after = history.at(-1);
	const query = { after, take: count + 1 };
	const key = JSON.stringify([scope, after, size]);
	function rows<T>(items: T[] | undefined) {
		return items?.slice(0, count);
	}
	function controls(items: { id: string }[] | undefined, busy = false) {
		if (!items || (!history.length && items.length <= 10)) return null;
		return (
			<CursorPager
				history={history}
				move={move}
				next={items.length > count ? items[count - 1].id : null}
				size={size}
				resize={resize}
				busy={busy}
			/>
		);
	}
	return { query, key, rows, controls, reset: () => move([]) };
}

export function useLocalPage<T>(items: T[] | undefined, filter: string) {
	const [size, resize] = usePageSize();
	const [state, set] = useState({ filter, page: 0 });
	const count = Number(size);
	const last = Math.max(0, Math.ceil((items?.length ?? 0) / count) - 1);
	const index = filter === state.filter ? Math.min(last, state.page) : 0;
	const go = (page: number) => set({ filter, page });
	return {
		rows: items?.slice(index * count, (index + 1) * count),
		controls:
			items && items.length > 10 ? (
				<Pagination
					size={size}
					index={index}
					total={last + 1}
					resize={(s) => {
						resize(s);
						go(0);
					}}
					previous={() => go(index - 1)}
					next={() => go(index + 1)}
					more={index < last}
				/>
			) : null,
	};
}
