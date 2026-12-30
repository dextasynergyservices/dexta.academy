import { SlidersHorizontal } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";

const query = "(max-width: 767px)";
function subscribe(notify: () => void) {
	const media = matchMedia(query);
	media.addEventListener("change", notify);
	return () => media.removeEventListener("change", notify);
}
export function usePhoneFilters() {
	return useSyncExternalStore(
		subscribe,
		() => matchMedia(query).matches,
		() => false,
	);
}

type Group = {
	label: string;
	value: string;
	options: { value: string; label: string }[];
	change: (value: string) => void;
};
// The first option in each group is the reset value. Dismissal discards the draft.
export function FilterSheet({
	groups,
	apply,
}: {
	groups: Group[];
	apply: () => void;
}) {
	const { t } = useTranslation("shell");
	const [open, set] = useState(false);
	const [draft, stage] = useState<string[]>([]);
	const count = groups.filter((g) => g.value !== g.options[0]?.value).length;
	return (
		<Dialog
			open={open}
			onOpenChange={(v) => {
				if (v) stage(groups.map((g) => g.value));
				set(v);
			}}
		>
			<DialogTrigger className="list-option">
				<SlidersHorizontal aria-hidden size={16} />
				{t("filtersTitle")}
				{count > 0 && <strong>{count}</strong>}
			</DialogTrigger>
			<DialogContent className="filter-sheet">
				<DialogTitle>{t("filtersTitle")}</DialogTitle>
				{groups.map(({ label, options }, i) => (
					<fieldset key={label}>
						<legend>{label}</legend>
						{options.map((option) => (
							<label key={option.value}>
								<input
									type="radio"
									name={`filter-${i}`}
									checked={draft[i] === option.value}
									onChange={() =>
										stage(draft.map((v, j) => (i === j ? option.value : v)))
									}
								/>
								{option.label}
							</label>
						))}
					</fieldset>
				))}
				<div className="dialog-actions">
					<button
						type="button"
						onClick={() => stage(groups.map((g) => g.options[0].value))}
					>
						{t("clearList")}
					</button>
					<button
						type="button"
						className="action"
						onClick={() => {
							for (const [i, g] of groups.entries()) g.change(draft[i]);
							apply();
							set(false);
						}}
					>
						{t("applyFilters")}
					</button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
