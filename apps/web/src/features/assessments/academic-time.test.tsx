import { render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { expect, it } from "vitest";
import { AcademicTime } from "./academic-time";

it.each(["en-GB", "fr-FR"])(
	"keeps the Lagos date across midnight in %s",
	async (language) => {
		const i18n = createInstance();
		await i18n.init({ lng: language, resources: {} });
		const stamp = "2026-12-31T23:15:20Z";
		const { container, unmount } = render(
			<I18nextProvider i18n={i18n}>
				<AcademicTime stamp={stamp} />
				<AcademicTime stamp={stamp} dateOnly />
			</I18nextProvider>,
		);
		const [deadline, history] = container.querySelectorAll("time");
		const local = new Date("2027-01-01T00:15:20Z");
		const date = new Intl.DateTimeFormat(language, {
			dateStyle: "medium",
			timeZone: "UTC",
		}).format(local);
		expect(deadline.dateTime).toBe(stamp);
		expect(deadline.textContent).toContain(date);
		expect(deadline.textContent).toContain("00:15:20 WAT");
		expect(history.textContent).toBe(date);
		unmount();
	},
);
