import { test, expect } from "@playwright/test";
import { initialRules } from "@dexta/pkg-contracts";
import { startTestWeb } from "./server.js";
test("administrator policies preview, publish and survive reload", async ({
	page,
}) => {
	const stop = await startTestWeb(5226, false);
	try {
		const id = crypto.randomUUID();
		let policy = { revision: 0, rules: initialRules };
		await page.route("**/api/v1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path.endsWith("/me"))
				return route.fulfill({
					json: {
						id,
						name: "Synthetic administrator",
						email: "admin@example.invalid",
						locale: "en",
						timezone: "Africa/Lagos",
						enabledMfa: true,
						verifiedMfa: true,
						requiresMfa: true,
						grants: [{ id, role: "admin", scope: id, label: "Academy" }],
					},
				});
			if (path.endsWith("/business-policies")) {
				if (route.request().method() === "POST") {
					const change = route.request().postDataJSON();
					expect(change.revision).toBe(policy.revision);
					expect(change.reason).toBe("Synthetic pilot");
					policy = { revision: policy.revision + 1, rules: change.rules };
				}
				return route.fulfill({ json: policy });
			}
			return route.fulfill({ json: [] });
		});
		await page.goto("http://127.0.0.1:5226/admin/admin/policies");
		const input = page.getByLabel("Minimum team size");
		await expect(input).toHaveValue("3");
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 860 });
			await page.emulateMedia({ colorScheme: width % 3 ? "light" : "dark" });
			await expect(input).toBeVisible();
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= window.innerWidth,
				),
			).toBe(true);
		}
		await input.fill("2");
		await page.getByLabel("Reason for change").fill("Synthetic pilot");
		await page.getByRole("button", { name: "Review changes" }).click();
		expect(policy.revision).toBe(0);
		await page
			.getByRole("button", { name: "Publish for future cohorts" })
			.click();
		await expect(page.getByText("Published", { exact: true })).toBeVisible();
		await page.reload();
		await expect(input).toHaveValue("2");
	} finally {
		stop();
	}
});
