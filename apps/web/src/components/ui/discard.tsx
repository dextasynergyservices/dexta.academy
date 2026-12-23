import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "./dialog";

let request: ((result: boolean) => void) | undefined;
export function askDiscard() {
	if (request) return Promise.resolve(false);
	return new Promise<boolean>((resolve) => {
		request = resolve;
		window.dispatchEvent(new Event("academy:discard"));
	});
}
function finish(value: boolean) {
	const answer = request;
	request = undefined;
	answer?.(value);
}
export function DiscardDialog() {
	const { t } = useTranslation("shell");
	const [show, open] = useState(false);
	const cancel = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const start = () => open(true);
		window.addEventListener("academy:discard", start);
		return () => {
			window.removeEventListener("academy:discard", start);
			finish(false);
		};
	}, []);
	function close(value: boolean) {
		open(false);
		finish(value);
	}
	return (
		<Dialog
			open={show}
			onOpenChange={(value) => {
				if (!value) close(false);
			}}
		>
			<DialogContent className="flow discard-sheet" initialFocus={cancel}>
				<DialogTitle>{t("discardTitle")}</DialogTitle>
				<DialogDescription>{t("discardHint")}</DialogDescription>
				<div className="discard-buttons">
					<button type="button" ref={cancel} onClick={() => close(false)}>
						{t("keepEditing")}
					</button>
					<button className="action" type="button" onClick={() => close(true)}>
						{t("discardChanges")}
					</button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
