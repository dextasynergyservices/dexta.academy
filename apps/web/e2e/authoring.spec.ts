import { expect, test } from "@playwright/test";
import { startTestWeb } from "./server.js";

test("draft answers stay separate from scoring keys when labels match", async ({
	page,
}) => {
	const stop = await startTestWeb(5221, false);
	try {
		const duplicates: string[] = [];
		page.on("console", (message) => {
			if (message.text().includes("children with the same key"))
				duplicates.push(message.text());
		});
		const id = crypto.randomUUID();
		await page.route("**/api/v1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path.endsWith("/me"))
				return route.fulfill({
					json: {
						id,
						name: "Synthetic Lead",
						email: "lead@example.invalid",
						locale: "en",
						timezone: "Africa/Lagos",
						enabledMfa: true,
						verifiedMfa: true,
						requiresMfa: true,
						grants: [{ id, role: "lead", scope: id, label: "Engineering" }],
					},
				});
			if (path.endsWith("/academic-tracks"))
				return route.fulfill({
					json: [
						{
							scope: id,
							version: id,
							title: "Engineering",
							author: true,
							lead: true,
							grader: true,
							lessons: [],
						},
					],
				});
			return route.fulfill({ json: [] });
		});
		await page.goto("http://127.0.0.1:5221/admin/lead/content#assessments");
		const button = (name: string) =>
			page.getByRole("button", { name, exact: true });
		await button("New assessment").click();
		const choices = page.locator("section.academic").getByRole("radio");
		await button("Preview").click();
		await expect(choices).toHaveCount(2);
		await button("Edit").click();
		await page.getByLabel(/Options, one per line/).fill("Draft\nDraft");
		await button("Scoring keys").click();
		await choices.last().check();
		await button("Preview").click();
		await expect(choices.last()).not.toBeChecked();
		await choices.first().check();
		await button("Scoring keys").click();
		await expect(choices.first()).not.toBeChecked();
		await expect(choices.last()).toBeChecked();
		expect(duplicates).toEqual([]);
	} finally {
		stop();
	}
});
