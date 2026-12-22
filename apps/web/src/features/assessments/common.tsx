import {
	type AcademicScope,
	academicScopes,
	type Item,
	objective,
} from "@dexta/pkg-contracts";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import "./style.css";
export function Scope({
	children,
	initialScope = "",
	queueRole,
	authors = false,
}: {
	initialScope?: string;
	children: (s: AcademicScope) => React.ReactNode;
	queueRole?: "lead" | "mentor" | "evaluator" | undefined;
	authors?: boolean;
}) {
	const { t: s } = useTranslation("shell");
	const { t } = useTranslation("assessments");
	const [scopes, set] = useState<AcademicScope[]>();
	const [id, pick] = useState(initialScope);
	const [error, fail] = useState(false);
	useEffect(() => {
		let live = true;
		api
			.GET("/api/v1/academic-tracks", { cache: "no-store" })
			.then((r) => {
				if (live)
					set(academicScopes.parse(r.data).filter((s) => !authors || s.author));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [authors]);
	const current = scopes?.find((s) => s.scope === id) ?? scopes?.[0];
	return (
		<section
			className={queueRole ? "academic flow queue-page" : "academic flow"}
		>
			{!current ? (
				<>
					{queueRole && <h1>{t("queue")}</h1>}
					<p role="status">
						{t(error ? "error" : scopes ? "none" : "loading")}
					</p>
				</>
			) : (
				<>
					{queueRole ? (
						<div className="staff-caption">
							{current.title.split(" · ")[0]} · {s(queueRole)}
							{scopes && scopes.length > 1 && (
								<select
									className="scope-chip"
									aria-label={t("track")}
									value={current.scope}
									onChange={(e) => pick(e.target.value)}
								>
									{scopes.map((x) => (
										<option key={x.scope} value={x.scope}>
											{x.title}
										</option>
									))}
								</select>
							)}
						</div>
					) : scopes?.length === 1 ? (
						<small className="track-label">{current.title}</small>
					) : (
						<label className="track-label">
							{t("track")}
							<select
								value={current.scope}
								onChange={(e) => pick(e.target.value)}
							>
								{scopes?.map((s) => (
									<option key={s.scope} value={s.scope}>
										{s.title}
									</option>
								))}
							</select>
						</label>
					)}
					<div className="flow" key={current.scope}>
						{children(current)}
					</div>
				</>
			)}
		</section>
	);
}
export function Question({
	project = false,
	q,
	index,
	value,
	change,
}: {
	project?: boolean;
	q: Item;
	index: number;
	value: string;
	change: (value: string) => void;
}) {
	const { t } = useTranslation("assessments");
	const field = useId();
	const link = ["coding", "design", "external"].includes(q.type);
	const selected = value ? value.split(",") : [];
	return (
		<fieldset className="flow">
			<legend>
				{index + 1}. {q.prompt}
			</legend>
			{objective(q) ? (
				q.choices.map((choice, i) => (
					<label key={choice} className="option">
						<input
							name={q.id}
							type={q.type === "single" ? "radio" : "checkbox"}
							checked={selected.includes(String(i))}
							onChange={(e) =>
								change(
									q.type === "single"
										? String(i)
										: (e.target.checked
												? [...selected, String(i)]
												: selected.filter((k) => k !== String(i))
											).join(","),
								)
							}
						/>
						{choice}
					</label>
				))
			) : (
				<label htmlFor={field}>
					{t(
						link
							? "url"
							: project && q.type === "long"
								? "reflection"
								: "response",
					)}
					{link && project ? (
						<input
							type="url"
							id={field}
							placeholder="https://…"
							maxLength={4000}
							value={value}
							onChange={(e) => change(e.target.value)}
						/>
					) : (
						<textarea
							id={field}
							maxLength={4000}
							rows={q.type === "short" ? 2 : 5}
							value={value}
							onChange={(e) => change(e.target.value)}
						/>
					)}
				</label>
			)}
		</fieldset>
	);
}
