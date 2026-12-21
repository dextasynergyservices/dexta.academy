import { Link } from "@tanstack/react-router";
import { useTable } from "@tanstack/react-table";
import {
	ArrowRight,
	BookOpen,
	ChevronLeft,
	ChevronRight,
	Check,
	CodeXml,
	CirclePlay,
	PenTool,
	CalendarDays,
	Ellipsis,
	Layers,
	MessageCircle,
	PenLine,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogClose,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { reflections } from "@/lib/drafts";
import { cohortTime } from "@/lib/format";
import {
	address,
	pages,
	type Page,
	type Role,
	type tracks,
} from "../shell/navigation";
import { Problem } from "../shell/states";
type Track = (typeof tracks)[number];
export default function Preview({
	role,
	page,
	track,
}: {
	role: Role;
	page: Page;
	track: Track;
}) {
	const { t } = useTranslation("shell");
	if (role !== "learner")
		return <Staff key={role + page} role={role} page={page} />;
	if (page === "learn") return <Lesson key={track} track={track} />;
	if (page !== "home")
		return (
			<section className="flow">
				<h1>{t(page)}</h1>
				<Problem state="empty" />
			</section>
		);
	return <Home track={track} />;
}
function Home({ track }: { track: Track }) {
	const { t, i18n } = useTranslation("home");
	const { t: s } = useTranslation("shell");
	const SymbolIcon =
		track === "engineering" ? CodeXml : track === "product" ? Layers : PenTool;
	return (
		<div className="flow">
			<h1>{t("hello")}</h1>
			<div className="columns">
				<div className="flow">
					<article className="hero">
						<SymbolIcon className="hero-symbol" size={66} aria-hidden="true" />
						<div className="eyebrow">{t("continue")}</div>
						<h2>{t(track)}</h2>
						<div className="tag">
							{t("module")} · {t("lesson")}
						</div>
						<div className="between">
							<Link
								className="action"
								to="/app/$page"
								params={{ page: "learn" }}
							>
								<CirclePlay size={18} />
								{t("resume")}
							</Link>
							<small>{t("minutes")}</small>
						</div>
					</article>
					<section className="panel">
						<h2>{t("today")}</h2>
						{(
							[
								["review", "done", MessageCircle, "community"],
								["check", "pending", BookOpen, "learn"],
								["practice", "due", PenLine, "projects"],
							] as const
						).map(([key, status, Icon, url]) => (
							<Link
								key={key}
								className="row"
								to="/app/$page"
								params={{ page: url }}
							>
								<span className="tile">
									<Icon size={19} />
								</span>
								<strong>{t(key)}</strong>
								<small className={status}>
									{status === "done" && <Check size={14} />}
									{t(status)}
								</small>
								<ChevronRight size={16} />
							</Link>
						))}
					</section>
				</div>
				<div className="flow">
					<section className="panel">
						<h2>{t("progress")}</h2>
						<div className="between meter">
							<strong>
								{new Intl.NumberFormat(i18n.language, {
									style: "percent",
								}).format(12 / 30)}
							</strong>
							<p>{t("day", { day: 12, total: 30 })}</p>
						</div>
						<progress value={12} max={30} aria-label={t("progress")} />
						<p>{t("lessons")}</p>
					</section>
					<article className="panel flow">
						<div className="tag">
							<CalendarDays size={18} />
							{t("next")}
						</div>
						<div>
							<h2>{t("workshop")}</h2>
							<p>
								<time dateTime="2026-12-19T09:00:00Z">
									{cohortTime(new Date("2026-12-19T09:00:00Z"), i18n.language)}
								</time>
							</p>
						</div>
						<Link
							className="under"
							to="/app/$page"
							params={{ page: "profile" }}
						>
							{s("profile")}
							<ArrowRight size={16} />
						</Link>
					</article>
					<article className="panel flow">
						<div className="tag">
							<Layers size={18} />
							{t("project")}
						</div>
						<div>
							<h2>{t("brief")}</h2>
							<p>{t("team")}</p>
						</div>
						<Link
							className="under"
							to="/app/$page"
							params={{ page: "projects" }}
						>
							{s("projects")}
							<ArrowRight size={16} />
						</Link>
					</article>
				</div>
			</div>
		</div>
	);
}
function Lesson({ track }: { track: Track }) {
	const { t, i18n } = useTranslation("home");
	const [lastSave, remember] = useState<number>();
	const { t: s } = useTranslation();
	const [text, edit] = useState("");
	const [status, set] = useState<"saving" | "saved" | "failed" | "idle">(
		"idle",
	);
	const draft = useMemo(
		() => reflections({ account: "preview", enrollment: track, version: "1" }),
		[track],
	);
	useEffect(() => {
		let active = true;
		draft
			.get()
			.then((value) => {
				if (active && value) {
					remember(value.updatedAt);
					edit((current) => current || value.text);
				}
			})
			.catch(() => {
				if (active) set("failed");
			});
		return () => {
			active = false;
		};
	}, [draft]);
	async function save() {
		set("saving");
		try {
			remember(await draft.put(text));
			set("saved");
		} catch {
			set("failed");
		}
	}
	return (
		<div className="flow">
			<Link className="under" to="/app/$page" params={{ page: "home" }}>
				<ChevronLeft size={16} />
				{s("back")}
			</Link>
			<h1>{t(track)}</h1>
			<section className="panel flow">
				<h2>{t("objective")}</h2>
				<p className="reading">{t("read")}</p>
				<label>
					{t("draft")}
					<textarea
						rows={4}
						value={text}
						disabled={status === "saving"}
						onChange={(e) => {
							edit(e.target.value);
							set("idle");
						}}
					/>
					<small>{t("draftHint")}</small>
				</label>
				<Button disabled={!text.trim() || status === "saving"} onClick={save}>
					{status === "saving"
						? t("pendingSave")
						: status === "failed"
							? s("retry")
							: t("saveDraft")}
				</Button>
				<output>
					{status === "saved"
						? t("saved")
						: status === "failed"
							? s("failed")
							: ""}
				</output>
				{lastSave && (
					<small>
						{t("lastSave", {
							time: `${new Intl.DateTimeFormat(i18n.language, {
								dateStyle: "medium",
								timeStyle: "short",
								timeZone: "Africa/Lagos",
							}).format(lastSave)} WAT`,
						})}
					</small>
				)}
			</section>
		</div>
	);
}
function Staff({ role, page }: { role: Role; page: Page }) {
	const { t } = useTranslation("home");
	const { t: s } = useTranslation();
	const [offset, setOffset] = useState(0);
	const [query, search] = useState("");
	const [sort, order] = useState(0);
	const items = pages(role).filter(
		(k) => k !== page && s(k).toLowerCase().includes(query.toLowerCase()),
	);
	if (sort) items.sort((a, b) => sort * s(a).localeCompare(s(b)));
	const data = items.slice(offset, offset + 4).map((item) => ({ item }));
	const table = useTable({
		features: {},
		columns: [{ accessorKey: "item" }],
		data,
	});
	return (
		<div className="flow">
			<h1>{s(page)}</h1>
			<section className="panel flow">
				<div className="between">
					<h2>{t("quick")}</h2>
					<input
						type="search"
						aria-label={s("search")}
						placeholder={s("search")}
						value={query}
						onChange={(e) => {
							setOffset(0);
							search(e.target.value);
						}}
					/>
				</div>
				{items.length ? (
					<table className="responsive-list">
						<thead>
							<tr>
								<th
									aria-sort={
										sort === 0
											? "none"
											: sort === 1
												? "ascending"
												: "descending"
									}
								>
									<button
										type="button"
										aria-label={s("sort")}
										onClick={() => {
											order(sort === 1 ? -1 : 1);
											setOffset(0);
										}}
									>
										{t("section")} {sort === 1 ? "↑" : sort === -1 ? "↓" : "↕"}
									</button>
								</th>
								<th>{s("role")}</th>
								<th>
									<span className="sr-only">{t("open")}</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{table.getRowModel().rows.map(({ original: { item } }) => (
								<tr key={item}>
									<td>
										<Link to={address(role, item)}>{s(item)}</Link>
									</td>
									<td>{s(role)}</td>
									<td>
										<Dialog>
											<DialogTrigger
												aria-label={t("action", { name: s(item) })}
											>
												<Ellipsis />
											</DialogTrigger>
											<DialogContent showCloseButton={false} className="modal">
												<DialogTitle>{s(item)}</DialogTitle>
												<Link to={address(role, item)} className="action">
													{t("open")}
												</Link>
												<DialogClose>{s("cancel")}</DialogClose>
											</DialogContent>
										</Dialog>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				) : (
					<p>{s("noResults")}</p>
				)}
				<div className="between">
					<Button
						variant="outline"
						disabled={!offset}
						onClick={() => setOffset(offset - 4)}
					>
						{t("previous")}
					</Button>
					{t("page", { number: 1 + offset / 4 })}
					<Button
						variant="outline"
						disabled={offset + 4 >= items.length}
						onClick={() => setOffset(offset + 4)}
					>
						{t("nextPage")}
					</Button>
				</div>
			</section>
		</div>
	);
}
