import {
	type CatalogueItem,
	catalogueItem,
	cataloguePage,
} from "@dexta/pkg-contracts";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
	Archive,
	ArrowLeft,
	ArrowRight,
	BookOpen,
	ChevronRight,
	ChevronsUpDown,
	CodeXml,
	Diamond,
	MoreHorizontal,
	Pencil,
	Plus,
	Search,
	SlidersHorizontal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import {
	ActiveFilters,
	NameOrder,
	useChoice,
	useDirectory,
	useRestoreList,
} from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { address } from "../shell/navigation";
import { Loading, Problem } from "../shell/states";
import "./catalogue.css";
import "./directory.css";

type Mode = "create" | "edit" | "archive";
type Status = "all" | "active" | "archived";
type Page = ReturnType<typeof cataloguePage.parse>;
const link = (program?: string, track?: string) =>
	program ? `program=${program}${track ? `&track=${track}` : ""}` : "";
export default function Catalogue({ role }: { role: "admin" | "lead" }) {
	const hash = useLocation({ select: (l) => l.hash });
	const params = new URLSearchParams(hash);
	const program = params.get("program") ?? "";
	const track = params.get("track") ?? "";
	return <Directory role={role} key={hash} program={program} track={track} />;
}
function Directory({
	program,
	track,
	role,
}: {
	program: string;
	track: string;
	role: "admin" | "lead";
}) {
	const { t } = useTranslation("programs");
	const { t: s } = useTranslation("shell");
	const {
		search,
		set: setSearch,
		history,
		move,
		snapshot,
	} = useDirectory(`catalogue.${program}.${track}`);
	const [status, filter] = useChoice<Status>(
		program ? "tracks" : "programs",
		["all", "active", "archived"],
		"all",
	);
	const [sort, order] = useChoice(
		program ? "trackOrder" : "programOrder",
		["name", "-name"] as const,
		"name",
	);
	const [size, resize] = usePageSize();
	const [page, show] = useState<Page>();
	const [parent, select] = useState<CatalogueItem>();
	const [item, detail] = useState<CatalogueItem>();
	const [failure, fail] = useState<"error" | "restricted" | "notFound">();
	const [version, reload] = useState(0);
	const navigate = useNavigate();
	useRestoreList(snapshot, !!page);
	const [filters, toggleFilters] = useState(!!search || status !== "all");
	const [actions, menu] = useState(false);
	const [creatingProgram, createProgram] = useState(false);
	const [mode, open] = useState<Mode>();
	const [saved, notify] = useState(false);
	const [loading, busy] = useState(true);
	const after = history.at(-1);
	useEffect(() => {
		const controller = new AbortController();
		const signal = controller.signal;
		const query = { sort, size, after, status, q: search.trim() };
		async function load() {
			busy(true);
			fail(undefined);
			try {
				const owner = program
					? await api.GET("/api/v1/programs/{id}", {
							params: { path: { id: program } },
							signal,
						})
					: undefined;
				if (owner && !owner.data) throw owner.response.status;
				const record = track
					? await api.GET("/api/v1/tracks/{id}", {
							params: { path: { id: track } },
							signal,
						})
					: owner;
				if (record && !record.data) throw record.response.status;
				if (track && record?.data?.programId !== program) throw 404;
				const list = track
					? undefined
					: program
						? await api.GET("/api/v1/tracks", {
								params: { query: { ...query, programId: program } },
								signal,
							})
						: await api.GET("/api/v1/programs", { params: { query }, signal });
				if (list && !list.data) throw list.response.status;
				if (signal.aborted) return;
				select(owner ? catalogueItem.parse(owner.data) : undefined);
				detail(record ? catalogueItem.parse(record.data) : undefined);
				show(list ? cataloguePage.parse(list.data) : undefined);
			} catch (error) {
				if (!signal.aborted)
					fail(
						error === 403 ? "restricted" : error === 404 ? "notFound" : "error",
					);
			} finally {
				if (!signal.aborted) busy(false);
			}
		}
		const timer = setTimeout(() => void load(), search && !version ? 250 : 0);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [program, track, size, after, status, search, version, sort]);
	const refresh = () => reload((v) => v + 1);
	if (failure) return <Problem state={failure} retry={refresh} />;
	if (!page && !item) return <Loading />;
	if (
		!program &&
		page?.items.length &&
		!search &&
		!after &&
		status === "all" &&
		!location.hash
	)
		return (
			<Directory
				role={role}
				program={(page.items.find((p) => !p.archived) ?? page.items[0]).id}
				track=""
				key={page.items[0].id}
			/>
		);
	const create = () => (program ? createProgram(true) : open("create"));
	const editButtons = item && !item.archived && (
		<div className="cat-actions">
			{(["edit", "archive"] as const).map((key) => (
				<button
					type="button"
					disabled={loading}
					key={key}
					onClick={() => {
						menu(false);
						open(key);
					}}
				>
					{key === "edit" ? <Pencil size={16} /> : <Archive size={16} />}
					{t(key)}
				</button>
			))}
		</div>
	);
	return (
		<section className="catalogue flow program-space">
			{track && (
				<Link className="cat-back" to="." hash={link(program)}>
					<ArrowLeft size={16} />
					{parent?.name}
				</Link>
			)}
			<div className="program-header">
				<div className="cat-title">
					<span className="meta">
						<i />
						{track ? parent?.name : s(role)}
					</span>
					<h1>{track ? item?.name : s("programTracks")}</h1>
					<p>
						{track
							? item?.description || item?.code
							: program
								? t("intro")
								: t("chooseProgram")}
					</p>
				</div>
				{role === "admin" && !track && (
					<button type="button" className="program-add" onClick={create}>
						<Plus size={17} />
						{t("addProgram")}
					</button>
				)}
				{track && editButtons}
			</div>
			{program && !track && item && (
				<div className="program-bar">
					<h2>
						<Link to="." hash="list" title={t("switch")}>
							<span>{item.name}</span>
							<ChevronsUpDown size={16} />
						</Link>
					</h2>
					{item.archived ? (
						<span className="cat-tag">{t("archived")}</span>
					) : (
						<button
							className="square"
							type="button"
							aria-label={t("programActions")}
							onClick={() => menu(true)}
						>
							<MoreHorizontal size={18} />
						</button>
					)}
					<div className="program-tools">
						<button
							type="button"
							className="square"
							aria-label={t("filters")}
							aria-expanded={filters}
							onClick={() => toggleFilters(!filters)}
						>
							<SlidersHorizontal size={17} />
							{(status !== "all" || search) && <i />}
						</button>
						{page?.canCreate && (
							<button
								type="button"
								className="program-add"
								onClick={() => open("create")}
							>
								<Plus size={16} />
								{t("addTrack")}
							</button>
						)}
					</div>
				</div>
			)}
			{actions && item && (
				<Dialog open onOpenChange={menu}>
					<DialogContent className="modal flow">
						<DialogTitle>{item.name}</DialogTitle>
						<p>
							{item.code} · {t("days", { count: item.durationDays ?? 30 })} ·{" "}
							{t("trackCount", { count: item.trackCount })}
						</p>
						{item.description && <p>{item.description}</p>}
						{editButtons}
					</DialogContent>
				</Dialog>
			)}
			{creatingProgram && (
				<Editor
					mode="create"
					program=""
					close={() => createProgram(false)}
					done={(id) => {
						createProgram(false);
						void navigate({ to: ".", hash: link(id) });
					}}
				/>
			)}
			{saved && <p role="status">{t("saved")}</p>}
			{track && item && (
				<section className="panel flow">
					<h2>{t("mapping")}</h2>
					{item.competencies.length ? (
						<ul className="cat-tags">
							{item.competencies.map((label) => (
								<li className="cat-tag" key={label}>
									{label}
								</li>
							))}
						</ul>
					) : (
						<p>{t("none")}</p>
					)}
					<p>{item.activeVersion ?? t("unpublished")}</p>
					<Link
						className="jump-link"
						to={address(role, "content")}
						hash={link(program, track)}
					>
						{s("programLink")}
						<ArrowRight size={16} />
					</Link>
				</section>
			)}
			{page && (
				<>
					{(!program || filters) && (
						<div className="cat-head program-search">
							<div className="cat-filter">
								<label>
									<Search size={18} />
									<input
										type="search"
										maxLength={100}
										aria-label={t("search")}
										placeholder={t("search")}
										value={search}
										onChange={(e) => {
											setSearch(e.target.value);
											reload(0);
											move([]);
										}}
									/>
								</label>
								<select
									aria-label={t("status")}
									value={status}
									onChange={(e) => {
										filter(e.target.value as Status);
										move([]);
									}}
								>
									{(["all", "active", "archived"] as const).map((key) => (
										<option key={key} value={key}>
											{t(key)}
										</option>
									))}
								</select>
							</div>
						</div>
					)}
					<ActiveFilters
						items={[
							search && {
								id: "query",
								label: search,
								remove: () => {
									setSearch("");
									move([]);
								},
							},
							status !== "all" && {
								label: t(status),
								remove: () => {
									filter("all");
									move([]);
								},
							},
						]}
					>
						<NameOrder
							value={sort}
							change={(v) => {
								order(v);
								move([]);
							}}
						/>
					</ActiveFilters>
					<div className="program-grid" aria-busy={loading}>
						{page.items.map((row) => {
							const engineering =
								/engineer|software|coding/i.test(row.name) ||
								row.code === "ENG";
							const Icon = !program
								? BookOpen
								: engineering
									? CodeXml
									: /graphic/i.test(row.name)
										? Pencil
										: Diamond;
							return (
								<article
									key={row.id}
									className={
										program ? "track-tile program-card" : "program-card"
									}
								>
									<Link
										to="."
										hash={program ? link(program, row.id) : link(row.id)}
										className="cat-row"
									>
										{program && (
											<span
												className={
													engineering
														? "program-art engineering"
														: "program-art"
												}
											>
												<Icon size={42} strokeWidth={1.65} />
											</span>
										)}
										<div className="program-name">
											{!program && <BookOpen size={20} />}
											<h3>{row.name}</h3>
											<ChevronRight size={16} />
										</div>
										<p>
											{t("days", {
												count: row.durationDays ?? item?.durationDays ?? 30,
											})}{" "}
											·{" "}
											{program
												? [
														row.moduleCount !== undefined
															? t("modules", { count: row.moduleCount })
															: null,
														row.learnerCount !== undefined
															? t("learners", { count: row.learnerCount })
															: null,
													]
														.filter(Boolean)
														.join(" · ") || row.code
												: t("trackCount", { count: row.trackCount })}
										</p>
										<div className="program-pills">
											<span
												className={
													row.archived
														? ""
														: row.activeVersion || !program
															? "published"
															: ""
												}
											>
												{t(
													row.archived
														? "archived"
														: !program
															? "active"
															: row.activeVersion
																? "published"
																: "unpublished",
												)}
											</span>
											{program && row.activeVersion && (
												<span>{row.activeVersion}</span>
											)}
											{!program && <span>{row.code}</span>}
										</div>
									</Link>
									{program && (
										<Link
											className="program-manage"
											to={address(role, "content")}
											hash={link(program, row.id)}
										>
											{s("programLink")}
										</Link>
									)}
								</article>
							);
						})}
						{!page.items.length && (
							<div className="panel flow cat-empty">
								<BookOpen size={30} />
								<h3>
									{t(
										search || status !== "all"
											? "empty"
											: program
												? "noTracks"
												: "noPrograms",
									)}
								</h3>
								<p>
									{t(
										search || status !== "all"
											? "adjust"
											: program
												? item?.archived
													? "history"
													: "firstTrack"
												: role === "admin"
													? "firstProgram"
													: "assigned",
									)}
								</p>
							</div>
						)}
					</div>
					<CursorPager
						history={history}
						move={move}
						size={size}
						resize={resize}
						next={page.next}
						busy={loading}
					/>
				</>
			)}
			{mode && (
				<Editor
					mode={mode}
					program={program}
					item={mode === "create" ? undefined : item}
					close={() => open(undefined)}
					done={(id) => {
						if (mode === "create") {
							open(undefined);
							void navigate({
								to: ".",
								hash: program ? link(program, id) : link(id),
							});
							return;
						}
						notify(true);
						open(undefined);
						setSearch("");
						filter("all");
						move([]);
						refresh();
					}}
				/>
			)}
		</section>
	);
}
function Editor({
	mode,
	program,
	item,
	close,
	done,
}: {
	mode: Mode;
	program: string;
	item?: CatalogueItem;
	close: () => void;
	done: (id: string) => void;
}) {
	const { t } = useTranslation("programs");
	const [saving, setSaving] = useState(false);
	const [error, fail] = useState<"duplicate" | "stale" | "error">();
	const isTrack = item ? !!item.programId : !!program;
	const archive = mode === "archive";
	const [code, setCode] = useState(item?.code ?? "");
	const [previewName, setPreviewName] = useState(item?.name ?? "");
	const [manual, customize] = useState(false);
	async function submit(form: FormData) {
		const value = (key: string) => String(form.get(key) ?? "").trim();
		const fields = {
			name: value("name"),
			description: value("description"),
			...(!isTrack ? { durationDays: Number(value("duration")) } : {}),
		};
		const competencies = value("competencies")
			.split(",")
			.map((v) => v.trim())
			.filter(Boolean);
		setSaving(true);
		fail(undefined);
		try {
			const save = async () => {
				if (!item) {
					const body = { ...fields, code: value("code") };
					return isTrack
						? api.POST("/api/v1/tracks", {
								body: { ...body, programId: program, competencies },
							})
						: api.POST("/api/v1/programs", { body });
				}
				const params = { path: { id: item.id } };
				if (archive) {
					const body = { reason: value("reason"), revision: item.revision };
					return isTrack
						? api.POST("/api/v1/tracks/{id}/archive", { params, body })
						: api.POST("/api/v1/programs/{id}/archive", { params, body });
				}
				const body = { ...fields, revision: item.revision };
				return isTrack
					? api.PATCH("/api/v1/tracks/{id}", {
							params,
							body: { ...body, competencies },
						})
					: api.PATCH("/api/v1/programs/{id}", { params, body });
			};
			const result = await save();
			if (result.data) {
				done(result.data.id);
				return;
			}
			fail(
				result.response.status === 409
					? item
						? "stale"
						: "duplicate"
					: "error",
			);
		} catch {
			fail("error");
		} finally {
			setSaving(false);
		}
	}
	return (
		<Dialog
			open
			onOpenChange={(v) => {
				if (!v && !saving) close();
			}}
		>
			<DialogContent
				mobileEditor={!archive}
				className="modal flow program-dialog"
			>
				<DialogTitle>
					{archive
						? t("confirm", { name: item?.name })
						: item
							? `${t("edit")} · ${item.name}`
							: isTrack
								? t("addTrack")
								: t("addProgram")}
				</DialogTitle>
				<form
					className="flow cat-editor program-form"
					onSubmit={(e) => {
						e.preventDefault();
						void submit(new FormData(e.currentTarget));
					}}
				>
					{archive ? (
						<>
							<p>{t("history")}</p>
							<label>
								{t("reason")}
								<textarea
									required
									minLength={3}
									maxLength={500}
									name="reason"
								/>
							</label>
						</>
					) : (
						<>
							<label>
								{t(isTrack ? "name" : "programName")}
								<input
									required
									name="name"
									maxLength={100}
									pattern={".*\\S.*"}
									defaultValue={item?.name}
									placeholder={t(isTrack ? "trackPlaceholder" : "programName")}
									onChange={(e) => {
										setPreviewName(e.target.value);
										if (!item && !manual) {
											const slug = e.target.value
												.normalize("NFKD")
												.toUpperCase()
												.replace(/[^A-Z0-9]+/g, "-")
												.replace(/^-+|-+$/g, "");
											setCode(
												(/^[A-Z]/.test(slug) && slug.length > 1
													? slug
													: slug
														? `DX-${slug}`
														: ""
												).slice(0, 32),
											);
											fail(undefined);
										}
									}}
								/>
							</label>
							{!isTrack && (
								<label>
									{t("duration")}
									<input
										name="duration"
										type="number"
										required
										min={1}
										max={2147483647}
										defaultValue={item?.durationDays ?? 30}
									/>
									<small>{t("durationHint")}</small>
								</label>
							)}
							<label>
								{t("code")}
								<input
									required
									name="code"
									pattern="[A-Z][A-Z0-9_\-]{1,31}"
									title={t("invalid")}
									maxLength={32}
									readOnly={!!item}
									value={code}
									autoCapitalize="characters"
									aria-invalid={error === "duplicate"}
									onChange={(e) => {
										customize(true);
										setCode(e.currentTarget.value.toUpperCase());
										fail(undefined);
									}}
								/>
							</label>
							{error === "duplicate" && <p role="alert">{t(error)}</p>}

							<label>
								{t("description")}
								<textarea
									name="description"
									maxLength={1200}
									defaultValue={item?.description}
								/>
							</label>
							{isTrack && (
								<label>
									{t("competencies")}
									<textarea
										name="competencies"
										defaultValue={item?.competencies.join(", ")}
									/>
								</label>
							)}
						</>
					)}
					{!archive && previewName.trim() && (
						<div className="setup-example">
							<small>{t("cataloguePreview")}</small>
							<strong>{previewName.trim()}</strong>
							<span>{code}</span>
						</div>
					)}
					{error && error !== "duplicate" && <p role="alert">{t(error)}</p>}
					<div className="cat-actions dialog-actions">
						<DialogClose disabled={saving}>{t("cancel")}</DialogClose>
						<button type="submit" disabled={saving} className="action">
							{t(
								saving
									? "working"
									: archive
										? "archive"
										: !item && !isTrack
											? "createProgram"
											: "save",
							)}
						</button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
