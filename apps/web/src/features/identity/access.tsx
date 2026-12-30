import { Eye, EyeOff, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Brand } from "../shell/brand";
import { SignOut } from "./sign-out";
import "./access.css";
import { Turnstile } from "@marsidev/react-turnstile";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { api, apiOrigin } from "@/lib/api";
import { purgeDrafts } from "@/lib/drafts";
import { issue, RequestFailure } from "@/lib/feedback";
import { Preferences } from "../shell/preferences";
import { auth, checked, landing, me } from "./client";

declare module "@tanstack/react-router" {
	interface HistoryState {
		accessNotice?: "sent" | "success";
	}
}
type Fields = {
	name: string;
	email: string;
	password: string;
	code: string;
	timezone: string;
	support: string;
	deviceReady: boolean;
	policy: boolean;
	existing: boolean;
	backup: boolean;
};
export function AccessForm({
	title,
	hash,
}: {
	title: "login" | "invite" | "reset";
	hash: string;
}) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const [fragment] = useState(() => new URLSearchParams(hash));
	const token = fragment.get("token") || "";
	const [step, go] = useState<
		| "login"
		| "invite"
		| "reset"
		| "enable"
		| "code"
		| "verify"
		| "resendVerify"
		| "noAccess"
	>(fragment.has("verify") ? "verify" : title);
	const {
		register,
		handleSubmit,
		watch,
		reset,
		formState: { isSubmitting, errors },
	} = useForm<Fields>({
		mode: "onBlur",
		shouldUnregister: true,
		defaultValues: {
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		},
	});
	const [visible, reveal] = useState(false);
	const navigate = useNavigate();
	const initialNotice = useLocation({
		select: (loc) => loc.state.accessNotice,
	});
	const [notice, set] = useState(() =>
		step === "login" &&
		(initialNotice === "sent" || initialNotice === "success")
			? t(initialNotice)
			: "",
	);
	const [challenge, solve] = useState("");
	const [attempt, retry] = useState(0);
	const [setup, show] = useState<string[]>([]);
	const key = import.meta.env.VITE_TURNSTILE_SITE_KEY;
	const protectedAction =
		step === "resendVerify"
			? "verify"
			: ["invite", "login", "reset"].includes(step)
				? step
				: "";
	const localLogin =
		import.meta.env.DEV &&
		step === "login" &&
		!key &&
		[location.hostname, new URL(apiOrigin).hostname].every((host) =>
			["localhost", "127.0.0.1", "[::1]"].includes(host),
		);
	const action = localLogin ? "" : protectedAction;
	const password =
		step === "login" ||
		step === "enable" ||
		(step === "invite" && !watch("existing")) ||
		(step === "reset" && token);
	function requestVerification() {
		set("");
		reveal(false);
		reset({ email: watch("email") });
		solve("");
		go("resendVerify");
	}
	async function signedIn() {
		const member = await me();
		await purgeDrafts().catch(() => {});
		if (member.requiresMfa && !member.enabledMfa) go("enable");
		else if (member.grants.length) landing(member);
		else go("noAccess");
	}
	const sending = useRef(false);
	const submit = handleSubmit(async (f) => {
		if (sending.current) return;
		sending.current = true;
		set("");
		reveal(false);
		try {
			if (step === "invite") {
				checked(
					await api.POST("/api/v1/invitations/accept", {
						body: {
							email: f.email,
							name: f.name,
							token,
							challenge,
							timezone: f.timezone,
							policy: "v1",
							deviceReady: f.deviceReady,
							support: f.support,
							...(!f.existing ? { password: f.password } : {}),
						},
					}),
				);
				if (f.existing) return await signedIn();
			} else if (step === "verify") {
				await auth("verify-email", { token: fragment.get("verify") });
			} else if (step === "login") {
				const response = await auth("sign-in/email", {
					email: f.email,
					password: f.password,
					challenge,
				});
				reset();
				if (response.mfa) return go("code");
				return await signedIn();
			} else if (step === "enable") {
				const result = await auth("two-factor/enable", {
					password: f.password,
				});
				if (!result.totpURI || !result.backupCodes) throw Error();
				show([
					new URL(result.totpURI).searchParams.get("secret") || "",
					...result.backupCodes,
				]);
				reset();
				return go("code");
			} else if (step === "code") {
				await auth(
					f.backup ? "two-factor/verify-backup-code" : "two-factor/verify-totp",
					{ code: f.code },
				);
				show([]);
				return await signedIn();
			} else if (step === "resendVerify")
				await auth("send-verification-email", { email: f.email, challenge });
			else if (step === "reset")
				await auth(
					token ? "reset-password" : "request-password-reset",
					token
						? { token, newPassword: f.password, challenge }
						: { email: f.email, challenge },
				);
			const accessNotice =
				step === "verify" || (step === "reset" && token) ? "success" : "sent";
			reset();
			if (step === "resendVerify") {
				go("login");
				set(t(accessNotice));
			} else
				await navigate({
					to: "/login",
					replace: true,
					state: { accessNotice },
				});
		} catch (error) {
			const key = issue(error);
			if (
				key === "rateLimited" ||
				key === "serviceUnavailable" ||
				key === "connectionRead" ||
				key === "readTimeout"
			)
				set(s(key));
			else if (step === "login")
				set(
					t(
						error instanceof Error && error.message === "SESSION_ENDED"
							? "cookieHelp"
							: "loginFailed",
					),
				);
			else if (step === "code") set(t("codeFailed"));
			else if (
				step === "verify" ||
				step === "invite" ||
				(step === "reset" && token)
			)
				set(t("expiredHint"));
			else if (
				(step === "resendVerify" || step === "reset") &&
				error instanceof RequestFailure &&
				[400, 401, 403, 404].includes(error.status)
			)
				set(t("sent"));
			else set(t("failure"));
		} finally {
			sending.current = false;
			solve("");
			retry((n) => n + 1);
		}
	});
	return (
		<main className="access">
			<div className="access-layout">
				<Dialog>
					<DialogTrigger
						className="access-settings"
						aria-label={s("preferences")}
					>
						<SlidersHorizontal size={18} />
						<span>{s("preferences")}</span>
					</DialogTrigger>
					<DialogContent className="modal" showCloseButton={false}>
						<div className="between">
							<DialogTitle>{s("preferences")}</DialogTitle>
							<DialogClose aria-label={s("close")}>
								<X size={18} />
							</DialogClose>
						</div>
						<Preferences hideHeading />
					</DialogContent>
				</Dialog>

				<div className="access-intro">
					<Brand inline />
					<div className="access-copy">
						<div className="access-motto">{t("motto")}</div>
						<p className="access-title">{t("creator")}</p>
						<p className="access-detail">{t("practice")}</p>
					</div>
					<span className="access-light" aria-hidden="true" />
				</div>
				<section className="panel identity access-panel">
					<h1>
						{step === "login"
							? t("welcome")
							: step === "invite"
								? t("inviteHeading")
								: step === "reset"
									? s("reset")
									: t(step)}
					</h1>
					{step === "login" && <p>{t("loginHelp")}</p>}
					{step === "invite" && <p>{t("inviteHelp")}</p>}
					{step === "reset" && !token && <p>{t("resetHelp")}</p>}
					<output>{notice}</output>
					{step !== "noAccess" && (
						<form className="flow" onSubmit={submit} key={step}>
							{(step === "login" ||
								step === "invite" ||
								step === "resendVerify" ||
								(step === "reset" && !token)) && (
								<label>
									{t("email")}
									<input
										type="email"
										placeholder={t("example")}
										autoComplete="email"
										required
										aria-invalid={!!errors.email}
										aria-describedby={errors.email ? "email-error" : undefined}
										{...register("email", {
											required: true,
											validate: (_, values) =>
												!!values.email &&
												/^[^\s@]+@[^\s@]+$/.test(values.email),
										})}
									/>
									{errors.email && (
										<small
											className="field-hint-error"
											id="email-error"
											role="alert"
										>
											{t("emailHint")}
										</small>
									)}
								</label>
							)}
							{step === "invite" && (
								<>
									<label>
										{t("name")}
										<input required {...register("name")} />
									</label>
									<label>
										{t("zone")}
										<input required {...register("timezone")} />
									</label>
									<label>
										{t("support")}
										<textarea {...register("support")} />
									</label>
									<label>
										<input type="checkbox" {...register("existing")} />
										{t("existing")}
									</label>
									<label>
										<input type="checkbox" {...register("deviceReady")} />
										{t("device")}
									</label>
									<label>
										<input required type="checkbox" {...register("policy")} />
										{t("policy")}
									</label>
								</>
							)}
							{password && (
								<div className="password-field">
									<label htmlFor="access-password">
										{t(
											step === "login" || step === "enable"
												? "password"
												: "newPassword",
										)}
									</label>
									<div>
										<input
											id="access-password"
											type={visible ? "text" : "password"}
											placeholder={t("enterPassword")}
											autoComplete={
												step === "login" || step === "enable"
													? "current-password"
													: "new-password"
											}
											required
											minLength={12}
											aria-invalid={!!errors.password}
											aria-describedby={
												errors.password ? "password-error" : undefined
											}
											{...register("password", {
												required: true,
												minLength: 12,
											})}
										/>
										<button
											type="button"
											aria-label={t(visible ? "hidePassword" : "showPassword")}
											onClick={() => reveal(!visible)}
										>
											{visible ? <EyeOff size={18} /> : <Eye size={18} />}
										</button>
									</div>
									{errors.password && (
										<small
											id="password-error"
											className="field-hint-error"
											role="alert"
										>
											{t("passwordHint")}
										</small>
									)}
								</div>
							)}
							{step === "code" && (
								<>
									{setup.length > 0 ? (
										<>
											<p>{t("recovery")}</p>
											<code>{setup.join(" · ")}</code>
										</>
									) : (
										<label>
											<input type="checkbox" {...register("backup")} />
											{t("backup")}
										</label>
									)}
									<label>
										{t("code")}
										<input
											required
											autoComplete="one-time-code"
											{...register("code")}
										/>
									</label>
								</>
							)}
							{action &&
								(key ? (
									<Turnstile
										key={attempt}
										siteKey={key}
										options={{ action, size: "flexible" }}
										onSuccess={solve}
										onExpire={() => solve("")}
										onError={() => {
											solve("");
											set(t("challenge"));
										}}
									/>
								) : (
									<small className="access-check">
										<ShieldAlert size={16} />
										{t("challenge")}
									</small>
								))}
							<button
								className="action"
								aria-busy={isSubmitting}
								disabled={isSubmitting || Boolean(action && !challenge)}
								type="submit"
							>
								{isSubmitting
									? s("loading")
									: step === "login" || step === "invite"
										? s(step)
										: step === "reset"
											? token
												? s("reset")
												: t("sendLink")
											: t("continue")}
							</button>
						</form>
					)}
					<div className="access-links">
						{notice && step === "reset" && token && (
							<a href="/reset">{s("reset")}</a>
						)}
						{notice && step === "verify" && (
							<button type="button" onClick={requestVerification}>
								{t("resendVerify")}
							</button>
						)}
						{step === "login" ? (
							<>
								<Link to="/reset">{t("forgot")}</Link>
								<button type="button" onClick={requestVerification}>
									{t("resendVerify")}
								</button>
							</>
						) : (
							<a href="/login">{t("backLogin")}</a>
						)}
						{["enable", "noAccess", "code"].includes(step) && <SignOut />}
					</div>
				</section>
			</div>
		</main>
	);
}
