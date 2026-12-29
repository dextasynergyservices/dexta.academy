import { initialRules } from "@dexta/pkg-contracts";
import { fireEvent, render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { it, expect, vi } from "vitest";
import { api } from "../../lib/api";
import shell from "../shell/locales/en.json";
import Policies from "./policies";
vi.mock("@tanstack/react-router", () => ({ Link: "span" }));
vi.mock("../../lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }));
it("previews changed team thresholds and only acknowledges a confirmed revision", async () => {
	const i18n = createInstance();
	await i18n.init({ lng: "en", resources: { en: { shell } } });
	const rules = { ...initialRules, teamMin: 2 };
	vi.mocked(api.GET).mockResolvedValueOnce({
		data: { revision: 0, rules: initialRules },
		response: new Response(),
	});
	vi.mocked(api.POST).mockResolvedValueOnce({
		data: { revision: 1, rules },
		response: new Response(),
	});
	const view = render(
		<I18nextProvider i18n={i18n}>
			<Policies />
		</I18nextProvider>,
	);
	try {
		fireEvent.change(await view.findByLabelText(shell.teamMin), {
			target: { value: "2" },
		});
		fireEvent.change(view.getByLabelText(shell.policyReason), {
			target: { value: "Synthetic change" },
		});
		fireEvent.click(view.getByText(shell.policyReview));
		expect(api.POST).not.toHaveBeenCalled();
		fireEvent.click(view.getByText(shell.policyConfirm));
		await view.findByText(shell.policySaved);
		expect(api.POST).toHaveBeenCalledWith(
			"/api/v1/business-policies",
			expect.objectContaining({
				body: { revision: 0, rules, reason: "Synthetic change" },
			}),
		);
	} finally {
		view.unmount();
	}
});
