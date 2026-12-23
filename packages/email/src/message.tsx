import {
	Body,
	Button,
	Container,
	Head,
	Heading,
	Html,
	Preview,
	Text,
} from "@react-email/components";
import { render } from "@react-email/render";
import { emailDictionary } from "./index.js";
export type MailKind =
	| "invite"
	| "verify"
	| "reset"
	| "deadline"
	| "feedback"
	| "critical"
	| "digest";
export async function renderMail(
	kind: MailKind,
	locale: string,
	link: string,
	preview = false,
	digestCount?: number,
) {
	const dict = emailDictionary(locale, preview);
	const subject = dict[kind];
	const summary =
		kind === "digest" && digestCount ? `${dict.unread} · ${digestCount}` : null;
	const html = await render(
		<Html lang={preview && locale.split("-")[0] === "fr" ? "fr" : "en"}>
			<Head />
			<Preview>{subject}</Preview>
			<Body style={{ fontFamily: "sans-serif", backgroundColor: "#f7f7f7" }}>
				<Container style={{ backgroundColor: "#fff", padding: "32px" }}>
					<Text>DEXTA Academy</Text>
					<Heading>{subject}</Heading>
					{summary && <Text>{summary}</Text>}
					<Text>{dict.note}</Text>
					<Button
						style={{
							backgroundColor: "#171717",
							color: "#fff",
							padding: "14px 22px",
							borderRadius: "8px",
						}}
						href={link}
					>
						{dict.preview}
					</Button>
				</Container>
			</Body>
		</Html>,
	);
	return {
		subject,
		html,
		text: [subject, summary, dict.note, link].filter(Boolean).join("\n"),
	};
}
