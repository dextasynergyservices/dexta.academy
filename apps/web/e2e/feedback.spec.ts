import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

test("guard retry, enrollment recovery, undo and confirmed access expiry", async ({
	page,
}) => {
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5218, strictPort: true },
	});
	try {
		const id = crypto.randomUUID(),
			user = crypto.randomUUID();
		let available = false,
			expired = false,
			writes = 0;
		await page.route(/^https:\/\//, (r) => r.abort());
		await page.routeWebSocket("**/api/v1/notifications/live", (ws) =>
			ws.send(JSON.stringify({ v: 1, event: "notification.ready" })),
		);
		await page.route("**/api/v1/**", async (r) => {
			const path = new URL(r.request().url()).pathname;
			const json = (json: unknown, status = 200) => r.fulfill({ json, status });
			if (path.endsWith("/me"))
				return expired
					? json({}, 401)
					: available
						? json({
								id,
								name: "Sample Admin",
								email: "staff@example.invalid",
								locale: "en",
								timezone: "Africa/Lagos",
								enabledMfa: true,
								verifiedMfa: true,
								requiresMfa: false,
								grants: [{ id, role: "admin", scope: id, label: "Academy" }],
							})
						: json({ message: "Private exception" }, 503);
			if (path.endsWith("/staff"))
				return json({
					scopes: [{ id, name: "Engineering", cohortId: id, canManage: true }],
				});
			if (path.endsWith("/enrollments")) return json({ items: [], next: null });
			if (path.endsWith("/count")) return json({ unread: 0 });
			if (path.endsWith("/preview")) {
				const { selection } = r.request().postDataJSON();
				const selected = selection.include.includes(user);
				return json({
					count: selected ? 1 : 0,
					revision: "a".repeat(64),
					available: 2,
					matching: 1,
					next: null,
					excludedMatches: [],
					rows: [
						{
							id: user,
							name: "Test Learner",
							email: "learner@example.invalid",
							unassigned: true,
							selected,
						},
					],
				});
			}
			if (path.endsWith("/bulk")) {
				writes++;
				if (writes === 1) return r.abort();
				if (writes === 2)
					return json(
						{
							code: "CONFLICT",
							requestId: id,
							message: "Sensitive internal text",
							fieldErrors: { selection: ["alreadyEnrolled"] },
						},
						409,
					);
				return json({ count: 1 });
			}
			return json([]);
		});
		await page.goto("http://127.0.0.1:5218/admin/admin/learners");
		await expect(page.getByText(/temporarily unavailable/)).toBeVisible();
		await expect(page.getByText("Private exception")).toHaveCount(0);
		available = true;
		const button = (name: string) =>
			page.getByRole("button", { name, exact: true });
		await button("Try again").click();
		await page.setViewportSize({ width: 390, height: 844 });
		await button("Filters").click();
		const filters = page.getByRole("dialog", { name: "Filters" });
		await filters.getByLabel("With blockers").check();
		await page.keyboard.press("Escape");
		await button("Filters").click();
		await expect(filters.getByLabel("All learners")).toBeChecked();
		await filters.getByLabel("With blockers").check();
		await Promise.all([
			page.waitForRequest((r) => r.url().includes("attention=blocked")),
			button("Apply filters").click(),
		]);
		await expect(filters).toBeHidden();
		await button("Enroll learners").click();
		await expect(page.getByRole("dialog")).toHaveCSS("height", "844px");
		const row = page.locator(".enrollment-option input");
		await row.check();
		await button("Clear selection").click();
		await button("Undo").click();
		await expect(row).toBeChecked();
		await button("Review selection (1)").click();
		const reason = page.locator('textarea[name="reason"]');
		await reason.fill("Ok");
		await reason.blur();
		await expect(page.getByText(/at least 3 characters/)).toBeVisible();
		await reason.fill("Synthetic admission");
		await page.keyboard.press("Escape");
		await button("Keep editing").click();
		await expect(reason).toHaveValue("Synthetic admission");
		const confirm = button("Confirm enrollment (1)");
		await expect(confirm).toBeEnabled();
		await confirm.evaluate((el) => {
			if (!(el instanceof HTMLButtonElement)) throw Error();
			el.click();
			el.click();
		});
		await expect(
			page.getByText(/confirm enrollment. Check the roster/i),
		).toBeVisible();
		expect(writes).toBe(1);
		await expect(reason).toHaveValue("Synthetic admission");
		await button("Try again").click();
		await confirm.click();
		await expect(
			page.getByText(/already enrolled in this cohort/),
		).toBeVisible();
		await expect(page.getByText("Sensitive internal text")).toHaveCount(0);
		await checkLayout(page, "enrollment-conflict");
		await page.getByRole("alert").getByRole("button").click();
		await row.check();
		await button("Review selection (1)").click();
		await confirm.click();
		await expect(page.getByText(/Test Learner is now enrolled/)).toBeVisible();
		expired = true;
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(page.getByText(/session has expired/)).toBeVisible();
		await expect(page.locator(".roster-enroll")).toHaveCount(0);
	} finally {
		await server.close();
	}
});
