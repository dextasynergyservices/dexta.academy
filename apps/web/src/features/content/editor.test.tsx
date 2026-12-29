import { policy } from "@dexta/pkg-contracts";
import { fireEvent, render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { expect, it, vi } from "vitest";
import { Editor, empty } from "./editor";
import content from "./locales/en.json";

it("starts new grading drafts with the approved editable defaults", () => {
	const draft = policy.parse({ ...empty("policy"), title: "Synthetic cohort" });
	expect(draft).toMatchObject({
		weights: {
			daily: 15,
			assessments: 10,
			weekly: 25,
			capstone: 30,
			defence: 15,
			professionalism: 5,
		},
		teamPercent: 40,
		pass: 75,
		defenceMinimum: 60,
		minimumCompetency: 3,
		workshops: 3,
	});
	draft.weights.daily = 20;
	expect(policy.safeParse(draft).success).toBe(false);
	expect(empty("policy")).toMatchObject({ weights: { daily: 15 } });
});

it("keeps a prior version's values when editing a new copy", async () => {
	const i18n = createInstance();
	await i18n.init({ lng: "en", resources: { en: { content } } });
	const prior = policy.parse({
		...empty("policy"),
		title: "Existing",
		pass: 80,
		teamPercent: 35,
	});
	const set = vi.fn();
	const view = render(
		<I18nextProvider i18n={i18n}>
			<Editor body={prior} set={set} />
		</I18nextProvider>,
	);
	try {
		const field = view.getByLabelText("Pass threshold (%)");
		expect(field.getAttribute("value")).toBe("80");
		fireEvent.change(field, { target: { value: "82" } });
		expect(set).toHaveBeenCalledWith({ ...prior, pass: 82, teamPercent: 35 });
		expect(prior.pass).toBe(80);
	} finally {
		view.unmount();
	}
});
