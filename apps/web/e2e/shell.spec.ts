import { expect, test } from "@playwright/test";

test("searching a long field preserves its form value and keyboard focus", async ({
	page,
}) => {
	await page.goto("/app/catalog");
	const field = page.locator("select[name=role]");
	const toggle = page.locator(".choice-control button");
	for (const width of [360, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await toggle.click();
		const dialog = page.getByRole("dialog");
		const search = dialog.getByRole("searchbox");
		await search.fill("no-such-role");
		await expect(dialog.getByRole("status")).toBeVisible();
		await search.fill(width === 360 ? "mentor" : "admin");
		await search.press("ArrowDown");
		await page.keyboard.press("Enter");
		await expect(dialog).toHaveCount(0);
		await expect(toggle).toBeFocused();
		expect(
			await field.evaluate(
				(el: HTMLSelectElement) => el.form && new FormData(el.form).get("role"),
			),
		).toBe(width === 360 ? "mentor" : "admin");
	}
});
test("isolates practice drafts and clears them on account change", async ({
	page,
}) => {
	await page.goto("/app/learn");
	await expect(page.locator("textarea")).toBeVisible();
	const result = await page.evaluate(async () => {
		const modulePath = "/src/lib/drafts.ts";
		const { reflections, purgeDrafts }: typeof import("../src/lib/drafts.ts") =
			await import(modulePath);
		const scope = { account: "one", enrollment: "engineering", version: "1" };
		const first = reflections(scope);
		const second = reflections({ ...scope, account: "two" });
		await first.put("sample");
		const unrelated = await Promise.all([
			second.get(),
			reflections({ ...scope, version: "2" }).get(),
			reflections({ ...scope, enrollment: "product" }).get(),
		]);
		await second.put("another");
		await purgeDrafts();
		return [...unrelated, await first.get(), await second.get()].every(
			(value) => value === undefined,
		);
	});
	expect(result).toBe(true);
});
test("responsive role previews", async ({ page }) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	for (const role of [
		"learner",
		"mentor",
		"evaluator",
		"lead",
		"admin",
		"talent",
	]) {
		await page.goto(
			role === "learner" ? "/app/home" : `/admin/${role}/overview`,
		);
		await expect(page.locator("h1")).toBeVisible();
		if (role !== "learner")
			await expect(page.locator("tbody tr").first()).toBeVisible();
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await expect
				.poll(() =>
					page.locator("html").evaluate((el) => el.classList.contains("dark")),
				)
				.toBe(colorScheme === "dark");
			for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
				await page.setViewportSize({ width, height: 900 });
				if ([360, 1440].includes(width))
					await page.screenshot({
						path: `../../docs/evidence/v15/${role}-${colorScheme}-${width}.png`,
					});
				expect(
					await page.evaluate(() => document.documentElement.scrollWidth),
					role,
				).toBeLessThanOrEqual(width);
			}
		}
		if (role !== "learner") {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.getByRole("button", { name: "More", exact: true }).click();
			const sheet = page.getByRole("dialog");
			await expect(sheet).toBeVisible();
			await expect(sheet.getByRole("link")).toHaveCount(0);
			await sheet.locator(".nav-heading").first().click();
			await expect(sheet.getByRole("link").first()).toBeVisible();
			await page.keyboard.press("Escape");
			await expect(page.getByRole("dialog")).toHaveCount(0);
		}
	}
	expect(errors).toEqual([]);
});
test("switches theme and preview language, restores a local practice draft", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("link", { name: "Resume lesson" }).click();
	await page.locator("textarea").fill("Synthetic reflection");
	await page.context().setOffline(true);
	await expect(page.locator(".network-note")).toContainText("offline");
	await expect(page.locator("textarea")).toBeVisible();
	await page.context().setOffline(false);
	await expect(page.locator(".network-note")).toContainText("Back online");
	await expect(page.locator("textarea")).toBeVisible();
	await expect(page.locator("textarea")).toHaveValue("Synthetic reflection");
	await page.getByRole("button", { name: "Save draft" }).click();
	await expect(page.getByText("Draft saved on this device")).toBeVisible();
	await page.reload();
	await expect(page.locator("textarea")).toHaveValue("Synthetic reflection");
	await expect(page.getByText(/Last saved on this device/)).toBeVisible();
	await page.getByRole("button", { name: "Preferences" }).click();
	await page.getByLabel("Appearance").selectOption("dark");
	await expect(page.locator("html")).toHaveClass(/dark/);
	await page.getByLabel("Language").selectOption("fr");
	await expect(page.locator("html")).toHaveAttribute("lang", "fr");
	await expect(page).toHaveURL(/\/app\/learn$/);
	await page.keyboard.press("Escape");
	await page.reload();
	await expect(page.locator("html")).toHaveAttribute("lang", "fr");
	await expect(page.locator("html")).toHaveClass(/dark/);
});
test("rejects out-of-scope pages and recovers from failures", async ({
	page,
}) => {
	await page.goto("/admin/admin/candidates");
	await expect(page.getByText("Access restricted")).toBeVisible();
	await page.goto("/app/home");
	await page.getByRole("button", { name: "Preview role" }).click();
	await page.getByLabel("Preview state").selectOption("error");
	await page.getByRole("button", { name: "Try again" }).click();
	await expect(page.locator("h1")).toBeVisible();
});
test("design specimens, responsive controls and synthetic tracks", async ({
	page,
}) => {
	await page.goto("/app/catalog");
	await expect(
		page.getByRole("heading", { name: "Design system" }),
	).toBeVisible();
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme });
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 860 });
			await page.evaluate(() => document.fonts.ready);
			expect(
				await page
					.locator("main")
					.evaluate((el) => el.scrollWidth <= el.clientWidth),
			).toBe(true);
			if (width === 360 || width === 1280)
				await page.screenshot({
					path: `../../docs/evidence/v15/catalog-${colorScheme}-${width}.png`,
				});
		}
	}
	await page.getByRole("button", { name: "Check form" }).click();
	await expect(page.locator("#catalog-search")).toBeFocused();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/app/profile");
	for (const track of ["engineering", "product", "graphics"]) {
		await page.getByRole("combobox", { name: "Track" }).selectOption(track);
		await expect(page.getByRole("combobox", { name: "Track" })).toHaveValue(
			track,
		);
		const selected = await page
			.locator("main select")
			.first()
			.locator("option:checked")
			.innerText();
		await page.locator(".bottom a").first().click();
		await expect(page.locator(".meta span").first()).toHaveText(selected);
		await expect(page.locator("main h1")).toBeVisible();
		await page.screenshot({
			path: `../../docs/evidence/v15/track-${track}.png`,
		});
		await page.locator(".bottom a").last().click();
	}
});
test("state recovery, keyboard menu and sorting", async ({ page }) => {
	await page.goto("/admin/admin/overview");
	await page.getByRole("button", { name: "Sort by section" }).click();
	await expect(page.locator("th").first()).toHaveAttribute(
		"aria-sort",
		"ascending",
	);
	const trigger = page.locator("tbody button").first();
	await trigger.focus();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("dialog")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
	for (const state of [
		"loading",
		"empty",
		"offline",
		"restricted",
		"closed",
		"error",
	]) {
		await page.getByRole("button", { name: "Preview role" }).click();
		await page.getByLabel("Preview state").selectOption(state);
		if (state === "loading")
			await expect(page.locator('main [aria-busy="true"]')).toBeVisible();
		else await expect(page.locator('main [aria-live="polite"]')).toBeVisible();
		await page.screenshot({
			path: `../../docs/evidence/v15/state-${state}.png`,
		});
		await page.goto("/admin/admin/overview");
	}
});
