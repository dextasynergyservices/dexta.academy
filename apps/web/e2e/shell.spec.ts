import { test, expect } from "@playwright/test";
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
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 900 });
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				role,
			).toBeLessThanOrEqual(width);
		}
	}
	expect(errors).toEqual([]);
});
test("switches theme and preview language, restores a local practice draft", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("link", { name: "Continue learning" }).click();
	await page.locator("textarea").fill("Synthetic reflection");
	await page.context().setOffline(true);
	await expect(page.locator("textarea")).toBeHidden();
	await page.context().setOffline(false);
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
