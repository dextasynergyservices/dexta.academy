import type { ChatMessage } from "@dexta/pkg-contracts";
import {
	AtSign,
	CornerDownLeft,
	Link2,
	List,
	Maximize2,
	Minimize2,
	Send,
	Smile,
	X,
} from "lucide-react";
import { type ReactNode, type RefObject, useId, useState } from "react";
import { useTranslation } from "react-i18next";

function safeLink(value: string) {
	try {
		const url = new URL(value);
		return /^https:\/\//i.test(value) &&
			!url.username &&
			!url.password &&
			!/\s/.test(value)
			? url.href
			: null;
	} catch {
		return null;
	}
}
export function MessageText({ text }: { text: string }) {
	return (
		<>
			{text
				.split(/(https:\/\/[^\s<>"']+|@[\p{L}\p{N}_.-]+)/giu)
				.map((part, i) => {
					if (part.startsWith("@"))
						return <strong key={part + String(i)}>{part}</strong>;
					if (!/^https:/i.test(part)) return part;
					const label = part.replace(/[.,!?;:]+$/, "");
					const href = safeLink(label);
					return href ? (
						<span key={part + String(i)}>
							<a
								href={href}
								target="_blank"
								rel="noopener noreferrer nofollow ugc"
							>
								{label}
							</a>
							{part.slice(label.length)}
						</span>
					) : (
						part
					);
				})}
		</>
	);
}
export function Composer({
	group,
	input,
	body,
	items,
	account,
	write,
	send,
	online,
	children,
}: {
	group: boolean;
	input: RefObject<HTMLTextAreaElement | null>;
	body: string;
	items: ChatMessage[];
	account: string;
	write: (text: string) => void;
	send: () => void;
	online: boolean;
	children: ReactNode;
}) {
	const { t } = useTranslation("community");
	const [expanded, expand] = useState(false);
	const [cursor, move] = useState(0);
	const [index, select] = useState(0);
	const [dismissed, dismiss] = useState(false);
	const [link, edit] = useState<string | null>(null);
	const listId = useId();
	const query = body.slice(0, cursor).match(/(?:^|\s)@([^@\n]{0,64})$/u)?.[1];
	const people = new Map<string, string>();
	for (const m of items)
		if (!m.hidden && m.author !== account && m.name)
			people.set(m.author, m.name);
	const [palette, toggle] = useState(false);
	const names = [
		...(group ? ["everyone", "all"] : []),
		...[...people.values()].filter((name) => !/^(everyone|all)$/i.test(name)),
	];
	const matches =
		query === undefined || dismissed || link !== null
			? []
			: names
					.filter(
						(name) =>
							name
								.toLowerCase()
								.split(" ")
								.some((_, i) =>
									name
										.toLowerCase()
										.split(" ")
										.slice(i)
										.join(" ")
										.startsWith(query.toLowerCase()),
								) &&
							names.filter((x) => x.toLowerCase() === name.toLowerCase())
								.length === 1,
					)
					.slice(0, 6);
	const active = Math.min(index, matches.length - 1);
	function insert(
		value: string,
		start = input.current?.selectionStart ?? body.length,
		end = input.current?.selectionEnd ?? start,
	) {
		const before = body.slice(0, start);
		const next =
			before +
			(before && !value.startsWith("\n") && !/\s$/.test(before) ? " " : "") +
			value;
		const result = next + body.slice(end);
		if (result.length > 2000) return;
		write(result);
		move(next.length);
		select(0);
		dismiss(false);
		edit(null);
		requestAnimationFrame(() => {
			if (input.current?.value !== result) return;
			input.current?.focus();
			input.current?.setSelectionRange(next.length, next.length);
		});
	}
	function mention(name: string) {
		if (query !== undefined)
			insert(`@${name} `, cursor - query.length - 1, cursor);
	}
	return (
		<div className="message-entry" data-expanded={expanded}>
			{matches.length > 0 && (
				<div
					className="mention-results"
					id={listId}
					role="listbox"
					aria-label={t("suggest")}
				>
					{matches.map((name, i) => (
						<button
							role="option"
							aria-label={name}
							aria-selected={i === active}
							key={name}
							type="button"
							id={listId + i}
							onClick={() => mention(name)}
						>
							<span className="chat-icon" aria-hidden>
								{group && ["everyone", "all"].includes(name)
									? "@"
									: name
											.split(" ")
											.map((part) => part[0])
											.slice(0, 2)
											.join("")}
							</span>
							@{name}
							{group && (name === "everyone" || name === "all") && (
								<small>{t("everyone")}</small>
							)}
						</button>
					))}
				</div>
			)}
			{link !== null && (
				<div className="insert-link">
					<input
						type="url"
						ref={(el) => {
							if (el && link === "") el.focus();
						}}
						placeholder="https://"
						aria-label={t("addLink")}
						value={link}
						onChange={(e) => edit(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Escape") {
								edit(null);
								input.current?.focus();
							}
							if (e.key === "Enter") {
								e.preventDefault();
								if (safeLink(link) && link.length + body.length + 2 <= 2000)
									insert(`${link} `);
							}
						}}
					/>
					<button
						type="button"
						disabled={!safeLink(link) || link.length + body.length + 2 > 2000}
						onClick={() => insert(`${link} `)}
					>
						{t("insert")}
					</button>
					<button
						type="button"
						aria-label={t("cancel")}
						onClick={() => {
							edit(null);
							input.current?.focus();
						}}
					>
						<X size={17} />
					</button>
				</div>
			)}
			{palette && (
				<div className="quick-emoji">
					{[
						"👍",
						"🙌",
						"👏",
						"🎉",
						"🔥",
						"❤️",
						"💡",
						"✅",
						"👀",
						"🙂",
						"😂",
						"🤔",
					].map((icon) => (
						<button
							key={icon}
							type="button"
							onClick={() => {
								insert(icon);
								toggle(false);
							}}
						>
							{icon}
						</button>
					))}
				</div>
			)}
			{body.length >= 1600 && (
				<small className="message-limit" role="status">
					{body.length} / 2000
				</small>
			)}
			<div className="chat-compose">
				<textarea
					ref={input}
					maxLength={2000}
					rows={expanded ? 6 : 1}
					enterKeyHint="enter"
					value={body}
					placeholder={t("write")}
					aria-label={t("write")}
					aria-autocomplete="list"
					aria-controls={matches.length ? listId : undefined}
					aria-activedescendant={active >= 0 ? listId + active : undefined}
					onSelect={(e) => move(e.currentTarget.selectionStart)}
					onChange={(e) => {
						write(e.target.value);
						move(e.target.selectionStart);
						dismiss(false);
						select(0);
					}}
					onKeyDown={(e) => {
						if (e.nativeEvent.isComposing) return;
						if (matches.length) {
							if (e.key === "Escape") {
								e.preventDefault();
								dismiss(true);
								return;
							}
							if (e.key === "ArrowUp" || e.key === "ArrowDown") {
								e.preventDefault();
								select(
									(active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
										matches.length,
								);
								return;
							}
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								mention(matches[active]);
								return;
							}
						}
						if (
							e.key === "Enter" &&
							!e.shiftKey &&
							matchMedia("(pointer:fine)").matches
						) {
							e.preventDefault();
							if (online && body.trim() && link === null) send();
						}
					}}
				/>
				<div className="composer-tools">
					<button
						type="button"
						aria-expanded={expanded}
						aria-label={t(expanded ? "collapse" : "expand")}
						title={t(expanded ? "collapse" : "expand")}
						onClick={() => {
							expand(!expanded);
							input.current?.focus();
						}}
					>
						{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
					</button>
					<button
						type="button"
						aria-label={t("emoji")}
						title={t("emoji")}
						aria-expanded={palette}
						onClick={() => {
							edit(null);
							toggle(!palette);
						}}
					>
						<Smile size={18} />
					</button>
					{children}
					<button
						type="button"
						title={t("suggest")}
						aria-label={t("suggest")}
						onClick={() => {
							toggle(false);
							insert("@");
						}}
					>
						<AtSign size={18} />
					</button>
					<button
						type="button"
						title={t("addLink")}
						aria-label={t("addLink")}
						onClick={() => {
							toggle(false);
							edit(link === null ? "" : null);
						}}
					>
						<Link2 size={18} />
					</button>
					<button
						aria-label={t("listItem")}
						title={t("listItem")}
						type="button"
						onClick={() => insert(`${body ? "\n" : ""}• `)}
					>
						<List size={18} />
					</button>
					<button
						type="button"
						className="composer-break"
						aria-label={t("newLine")}
						title={t("newLine")}
						onClick={() => insert("\n")}
					>
						<CornerDownLeft size={18} />
					</button>
					<button
						className="action"
						aria-label={t("send")}
						type="submit"
						disabled={!body.trim() || !online || link !== null}
					>
						<Send size={18} />
					</button>
				</div>
			</div>
		</div>
	);
}
