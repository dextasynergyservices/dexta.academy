import { expect, test } from "@playwright/test";
import { startTestWeb } from "./server.js";

test("workspace navigation follows the active group, narrows results and opens the matching record", async ({
	page,
}) => {
	const stop = await startTestWeb(5282, false);
	try {
		const origin = "http://127.0.0.1:5282";
		const id = crypto.randomUUID();
		let role = "admin";
		const requests: string[] = [];
		await page.routeWebSocket("**/*", (socket) => socket.close());
		await page.route("**/*", (r) => {
			const url = new URL(r.request().url());
			if (url.origin !== origin && !url.pathname.startsWith("/api/"))
				return r.abort();
			if (!url.pathname.startsWith("/api/")) return r.continue();
			const json = (data: unknown) => r.fulfill({ json: data });
			if (url.pathname.endsWith("/access/people"))
				return json({
					rows: [
						{
							id,
							name: "Example learner",
							email: "learner@example.invalid",
							unassigned: false,
						},
					],
					next: null,
				});
			if (url.pathname.endsWith("/access")) {
				const params = url.searchParams;
				const email = "learner@example.invalid";
				return json({
					scopes: [{ id, label: "Practice", roles: ["learner"] }],
					rows: email.includes(params.get("q") ?? "")
						? [
								{
									id,
									scope: id,
									memberId: id,
									email,
									role: "learner",
									state: "active",
								},
							]
						: [],
					next: null,
				});
			}
			if (url.pathname.endsWith("/content/search"))
				return json({ items: [], more: false });
			if (url.pathname.endsWith("/me"))
				return json({
					id,
					name: "Example",
					email: "demo@example.invalid",
					locale: "en",
					timezone: "Africa/Lagos",
					enabledMfa: true,
					verifiedMfa: true,
					requiresMfa: false,
					grants: [{ id, role, scope: id, label: "Practice" }],
				});
			if (url.searchParams.has("q"))
				requests.push(`${url.pathname}?${url.searchParams}`);
			if (
				url.pathname.endsWith("/enrollments") &&
				url.searchParams.get("q") === "Alex"
			)
				return json({
					items: [
						{
							id,
							scope: id,
							name: "Alex Example",
							cohort: "Practice",
							track: "Design",
							state: "active",
							revision: 1,
							canManage: false,
							canTransfer: false,
						},
					],
					next: null,
				});
			if (
				url.pathname.endsWith("/cohorts") ||
				url.pathname.endsWith("/enrollments")
			)
				return json({ items: [], next: null });
			return json([]);
		});
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`${origin}/admin/admin/access`);
		const accessSearch = page.getByRole("searchbox", {
			name: "Search by email",
		});
		await expect(page.locator(".grant-row")).toContainText(
			"learner@example.invalid",
		);
		await accessSearch.fill("missing");
		await expect(
			page.getByText(
				"No matches. Try removing a filter or changing your search.",
			),
		).toBeVisible();
		await page.getByRole("button", { name: "Remove missing" }).click();
		await expect(accessSearch).toHaveValue("");
		await expect(page.locator(".grant-row")).toBeVisible();
		await page
			.getByRole("button", { name: /Sort Email.*descending/i })
			.first()
			.click();
		await expect(
			page.getByRole("button", { name: /Sort Email.*ascending/i }),
		).toBeVisible();
		const rail = page.locator("#sidebar-links");
		await expect(rail.locator("a")).toHaveCount(15);
		const academy = rail.getByRole("button", { name: "Academy", exact: true });
		const open = rail.locator('.nav-heading[aria-expanded="true"]');
		await expect(open).toHaveText("Administration");
		await expect(academy).toHaveAttribute("aria-expanded", "false");
		await academy.click();
		await expect(open).toHaveText("Academy");
		await academy.click();
		await expect(open).toHaveCount(0);
		await academy.click();
		await page.reload();
		await expect(
			page.getByRole("button", { name: /Sort Email.*ascending/i }),
		).toBeVisible();
		await expect(accessSearch).toHaveValue("");
		await expect(open).toHaveText("Administration");
		await rail
			.getByRole("link", { name: "Access management" })
			.scrollIntoViewIfNeeded();
		await page.screenshot({ path: "../../qa/nav-desktop.png" });
		const toggle = page.getByRole("button", { name: "Toggle sidebar" });
		await toggle.click();
		await rail.getByRole("link", { name: "Cohorts", exact: true }).hover();
		await expect(page.getByRole("tooltip")).toHaveText("Cohorts");
		await toggle.click();
		await page.keyboard.press("Control+k");
		const box = page.getByRole("combobox", { name: "Search workspace" });
		await expect(box).toBeFocused();
		await box.fill("Alex");
		await expect(
			page.getByRole("option", { name: /Alex Example/ }),
		).toBeVisible();
		expect(
			requests.some(
				(x) => x.includes("enrollments") && x.includes("workspace=admin"),
			),
		).toBeTruthy();
		await page.screenshot({ path: "../../qa/nav-search.png" });
		await box.press("Enter");
		await expect(page).toHaveURL(new RegExp(`/learners#learner=${id}`));
		await expect(page.locator(".desk-crumb strong")).toHaveText("Profile");
		await expect(open).toHaveText("Academy");
		await page.setViewportSize({ width: 360, height: 800 });
		await page.getByRole("button", { name: "More", exact: true }).click();
		const sheet = page.getByRole("dialog");
		await expect(sheet).toBeVisible();
		await expect(
			sheet.locator('.nav-heading[aria-expanded="true"]'),
		).toHaveCount(0);
		await sheet.getByRole("button", { name: "Academy", exact: true }).click();
		await expect(
			sheet.getByRole("link", { name: "Cohorts", exact: true }),
		).toBeVisible();
		await page.screenshot({ path: "../../qa/nav-mobile.png" });
		await page.keyboard.press("Escape");
		await page.keyboard.press("Control+k");
		await box.fill("create cohort");
		await box.press("Enter");
		await expect(page).toHaveURL(/cohorts#cohort=new/);
		await page.goto(`${origin}/admin/admin/access`);
		await expect(page.locator(".grant-row")).toBeVisible();
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(360);
		await page.getByRole("button", { name: "More", exact: true }).click();
		await expect(
			sheet.locator('.nav-heading[aria-expanded="true"]'),
		).toHaveText("Administration");
		role = "talent";
		await page.goto(`${origin}/admin/talent/settings`);
		await page.getByRole("button", { name: "Search", exact: true }).click();
		requests.length = 0;
		await box.fill("Alex");
		await expect(
			page.getByText("No matches. Try another search."),
		).toBeVisible();
		await page.waitForTimeout(450);
		expect(requests).toEqual([]);
		await box.fill("Invite users");
		await expect(page.getByRole("option")).toHaveCount(0);
		await box.fill("overview");
		await box.press("Enter");
		await expect(page).toHaveURL(/talent\/overview/);
	} finally {
		await stop();
	}
});
