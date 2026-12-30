import { Check, ChevronsUpDown, CodeXml, Layers3, PenTool } from "lucide-react";
import { createContext, type ReactNode, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ChoiceSearch } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import "../learning/study.css";
import "./track-picker.css";

export function TrackIcon({
	track,
	size = 20,
}: {
	track: string;
	size?: number;
}) {
	const Icon = /engineer/i.test(track)
		? CodeXml
		: /graphic/i.test(track)
			? PenTool
			: Layers3;
	return <Icon aria-hidden="true" size={size} strokeWidth={1.7} />;
}

type Choice = { id: string; track: string; cohort?: string };
export function TrackPicker({
	paths,
	current,
	choose,
	online = true,
	label,
}: {
	paths: Choice[];
	current: Choice;
	choose: (id: string) => void;
	online?: boolean;
	label: string;
}) {
	const [open, set] = useState(false);
	const { t, i18n } = useTranslation("shell");
	const [query, update] = useState("");
	const searchable = paths.length >= 5;
	const matches = searchable
		? paths.filter((path) =>
				[path.cohort, path.track]
					.join(" ")
					.toLocaleLowerCase(i18n.language)
					.includes(query.trim().toLocaleLowerCase(i18n.language)),
			)
		: paths;
	const multiple = paths.some((p) => p.id !== current.id);
	return (
		<>
			<button
				type="button"
				className="path-picker"
				aria-label={[label, current.track, current.cohort]
					.filter(Boolean)
					.join(" · ")}
				aria-haspopup="dialog"
				aria-expanded={open}
				disabled={!online || !multiple}
				onClick={() => {
					update("");
					set(true);
				}}
			>
				<TrackIcon track={current.track} />
				<span>{current.track}</span>
				{multiple && <ChevronsUpDown size={16} aria-hidden />}
			</button>
			<Dialog open={open} onOpenChange={set}>
				<DialogContent>
					<DialogTitle>{label}</DialogTitle>
					{searchable && <ChoiceSearch query={query} update={update} />}
					<div className="path-options">
						{!matches.length && <p role="status">{t("noChoices")}</p>}
						{matches.map((p) => (
							<button
								key={p.id}
								type="button"
								aria-pressed={current.id === p.id}
								onClick={() => {
									set(false);
									if (current.id !== p.id) choose(p.id);
								}}
							>
								<span className="tile-icon">
									<TrackIcon track={p.track} />
								</span>
								<span>
									<strong>{p.track}</strong>
									{p.cohort && <small>{p.cohort}</small>}
								</span>
								{current.id === p.id && <Check size={18} aria-hidden />}
							</button>
						))}
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}

// The overview's release or review panel owns its choices and its data.
const OverviewSlot = createContext<HTMLDivElement | null>(null);
export function OverviewHeader({ children }: { children: ReactNode }) {
	const [target, setTarget] = useState<HTMLDivElement | null>(null);
	return (
		<OverviewSlot.Provider value={target}>
			<div ref={setTarget} className="overview-switch" />
			{children}
		</OverviewSlot.Provider>
	);
}

export function ScopePicker({
	options,
	value,
	choose,
	label,
	all,
	caption,
	inline = false,
}: {
	options: readonly { id: string; name: string }[];
	value: string;
	choose: (id: string) => void;
	label: string;
	all?: string;
	caption?: string;
	inline?: boolean;
}) {
	const target = useContext(OverviewSlot);
	if (!options.length) return null;
	const paths: Choice[] = options.map(({ id, name }) => {
		const split = name.lastIndexOf(" · ");
		return split < 0
			? { id, track: name }
			: { id, track: name.slice(split + 3), cohort: name.slice(0, split) };
	});
	if (all) paths.unshift({ id: "", track: all });
	const current = paths.find((p) => p.id === value) ?? { id: "", track: label };
	const picker = (
		<TrackPicker
			paths={paths}
			current={current}
			choose={choose}
			label={label}
		/>
	);
	if (inline) return picker;
	const prefix = caption;
	const row = (
		<div className="study-top scope-top">
			<div className="study-kicker">
				<i />
				<span>
					{[prefix, current.cohort ?? (!prefix ? label : null)]
						.filter(Boolean)
						.join(" · ")}
				</span>
			</div>
			{picker}
		</div>
	);
	return target ? createPortal(row, target) : row;
}
