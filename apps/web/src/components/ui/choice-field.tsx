import { Check, Search } from "lucide-react";
import { type ComponentPropsWithoutRef, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import "./choice-field.css";

export function ChoiceSearch({
	query,
	update,
}: {
	query: string;
	update: (value: string) => void;
}) {
	const { t } = useTranslation("shell");
	return (
		<label className="choice-search">
			<Search size={17} aria-hidden />
			<input
				type="search"
				autoComplete="off"
				aria-label={t("searchChoices")}
				placeholder={t("searchChoices")}
				value={query}
				onChange={(e) => update(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter" || e.key === "ArrowDown") {
						e.preventDefault();
						const list = e.currentTarget.closest(".dialog-body");
						list
							?.querySelector<HTMLButtonElement>(
								".choice-results button:enabled,.path-options button:enabled",
							)
							?.focus();
					}
				}}
			/>
		</label>
	);
}

type Props = ComponentPropsWithoutRef<"select"> & {
	label: string;
	hideLabel?: boolean;
};
// The select stays mounted for native validation, keyboard input, form reset and submission.
export function ChoiceField({
	label,
	children,
	id,
	hideLabel,
	...props
}: Props) {
	const key = useId();
	const select = useRef<HTMLSelectElement>(null);
	const { t, i18n } = useTranslation("shell");
	const [query, update] = useState("");
	const [open, setOpen] = useState(false);
	const [error, fail] = useState("");
	const options = open ? Array.from(select.current?.options ?? []) : [];
	const needle = query.trim().toLocaleLowerCase(i18n.language);
	const matches = options.filter((o) =>
		o.label.toLocaleLowerCase(i18n.language).includes(needle),
	);
	function choose(option: HTMLOptionElement) {
		const field = select.current;
		if (
			!field ||
			field.matches(":disabled") ||
			option.disabled ||
			!field.contains(option)
		)
			return;
		setOpen(false);
		if (field.selectedIndex === option.index) return;
		field.selectedIndex = option.index;
		field.dispatchEvent(new Event("input", { bubbles: true }));
		field.dispatchEvent(new Event("change", { bubbles: true }));
	}
	return (
		<div className="choice-field">
			<label
				className={hideLabel ? "sr-only" : undefined}
				id={`${key}-label`}
				htmlFor={id ?? key}
			>
				{label}
			</label>
			<div className="choice-control">
				<select
					{...props}
					id={id ?? key}
					ref={select}
					aria-invalid={error ? true : props["aria-invalid"]}
					aria-describedby={error ? `${key}-error` : props["aria-describedby"]}
					onInvalid={(e) => {
						fail(e.currentTarget.validationMessage);
						props.onInvalid?.(e);
					}}
					onChange={(e) => {
						fail("");
						props.onChange?.(e);
					}}
				>
					{children}
				</select>
				<button
					type="button"
					aria-haspopup="dialog"
					aria-expanded={open}
					aria-label={t("searchChoices")}
					aria-describedby={`${key}-label`}
					title={t("findChoice", { label })}
					disabled={props.disabled}
					onClick={() => {
						update("");
						setOpen(true);
					}}
				>
					<Search size={17} aria-hidden />
				</button>
			</div>
			{error && (
				<small id={`${key}-error`} role="alert">
					{error}
				</small>
			)}
			{open && (
				<Dialog open onOpenChange={setOpen}>
					<DialogContent className="choice-dialog">
						<DialogTitle>{label}</DialogTitle>
						<ChoiceSearch query={query} update={update} />
						<div className="choice-results">
							{matches.map((option) => (
								<button
									type="button"
									key={option.index}
									disabled={option.disabled}
									aria-pressed={option.selected}
									onClick={() => choose(option)}
								>
									<span>{option.label}</span>
									{option.selected && <Check size={18} aria-hidden />}
								</button>
							))}
							{!matches.length && <p role="status">{t("noChoices")}</p>}
						</div>
					</DialogContent>
				</Dialog>
			)}
		</div>
	);
}
