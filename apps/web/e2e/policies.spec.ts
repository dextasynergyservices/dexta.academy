import { initialRules } from "@dexta/pkg-contracts";
import { expect, test } from "@playwright/test";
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
		const input = page.getByRole("spinbutton", {
			name: "Minimum team size",
			exact: true,
		});
		await expect(input).toHaveValue("3");
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 860 });
			await page.emulateMedia({ colorScheme: width % 3 ? "light" : "dark" });
			await expect(input).toBeVisible();
			if ([360, 1280].includes(width))
				await page.screenshot({
					path: `../../docs/evidence/v15/policies-${width}.png`,
					fullPage: true,
				});
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= window.innerWidth,
				),
			).toBe(true);
		}
		await expect(
			page.getByRole("link", { name: /Grading and graduation/ }),
		).toHaveAttribute("href", /content#kind=policy/);
		await input.fill("6");
		await expect(page.getByText(/Minimum team size must/)).toBeVisible();
		await page
			.getByRole("button", { name: "Decrease Minimum team size" })
			.click();
		await expect(input).toHaveValue("5");
		await input.fill("2");
		await expect(
			page.getByRole("button", { name: "Review changes" }),
		).toBeDisabled();
		await page.getByLabel("Reason for change").fill("Synthetic pilot");
		await page.getByRole("button", { name: "Review changes" }).click();
		expect(policy.revision).toBe(0);
		const dialog = page.getByRole("dialog");
		await expect(dialog).toContainText("3 → 2");
		await dialog.getByRole("button", { name: "Return to editing" }).click();
		await expect(input).toHaveValue("2");
		await page.setViewportSize({ width: 360, height: 740 });
		await page.getByRole("button", { name: "Review changes" }).click();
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
