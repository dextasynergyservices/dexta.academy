import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { preview } from "vite";

test.beforeEach(async ({ context }) => {
	await context.route(/^https:\/\//, (route) => route.abort());
});
test("production caches only public assets and keeps private routes restricted offline", async ({
	page,
	context,
}) => {
	test.skip(!existsSync("dist/sw.js"), "Build the production web app first");
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5200, strictPort: true },
	});
	try {
		const origin = "http://127.0.0.1:5200";
		await page.goto(`${origin}/login`);
		await page.evaluate(async () => {
			await navigator.serviceWorker.ready;
		});
		await context.setOffline(true);
		await page.reload();
		await expect(
			page.getByRole("heading", { name: "Welcome back" }),
		).toBeVisible();
		await page.goto(`${origin}/app/home`);
		await expect(page.getByText(/connection was interrupted/)).toBeVisible();
		await expect(page.getByRole("navigation")).toHaveCount(0);
		const urls = await page.evaluate(async () => {
			const requests = await Promise.all(
				(await caches.keys()).map(async (name) =>
					(await caches.open(name)).keys(),
				),
			);
			return requests.flat().map((r) => r.url);
		});
		expect(urls.length).toBeGreaterThan(0);
		for (const url of urls) {
			const entry = new URL(url);
			expect(entry.origin).toBe(origin);
			expect(entry.pathname).toMatch(
				/^\/(index\.html|manifest\.webmanifest|theme\.js|favicon\.svg|academy-\d+\.png|assets\/[^/]+\.(js|css|woff2))$/,
			);
		}
	} finally {
		await context.setOffline(false);
		await server.close();
	}
});
test("production enforces role routes and renders scoped management tools", async ({
	page,
}) => {
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5201, strictPort: true },
	});
	try {
		let role = "learner";
		await page.emulateMedia({ colorScheme: "light" });
		const id = "00000000-0000-4000-8000-000000000001";
		await page.route("**/api/v1/me", (route) =>
			route.request().method() === "PATCH"
				? route.fulfill({ json: { ok: true } })
				: route.fulfill({
						json: {
							id,
							email: "actor@example.invalid",
							name: "Test Actor",
							locale: "en",
							timezone: "Africa/Lagos",
							enabledMfa: true,
							verifiedMfa: true,
							requiresMfa: role !== "learner",
							grants: [{ id, role, scope: id, label: "Test scope" }],
						},
					}),
		);
		const fileList = (url: URL) =>
			url.pathname === "/api/v1/files" && url.searchParams.has("take");
		await page.route(fileList, (route) =>
			route.fulfill({ json: { files: [] } }),
		);
		let suspended = false;
		await page.route("**/api/v1/access?*", (route) => {
			const invites =
				new URL(route.request().url()).searchParams.get("kind") ===
				"invitations";
			return route.fulfill({
				json: {
					scopes: [{ id, label: "Synthetic Engineering", roles: ["learner"] }],
					rows: [
						{
							id,
							email: "demo@example.invalid",
							role: invites || role === "lead" ? "learner" : "mentor",
							scope: id,
							memberId: invites ? null : "00000000-0000-4000-8000-000000000009",
							state: invites
								? "expired"
								: suspended && role === "lead"
									? "scopeSuspended"
									: "active",
						},
					],
					next: null,
				},
			});
		});
		const host = "http://127.0.0.1:5201";
		await page.setViewportSize({ width: 360, height: 820 });
		for (const route of ["login", "reset", "invite"]) {
			await page.goto(`${host}/${route}`);
			await expect(page.locator("h1")).toBeVisible();
			await page.evaluate(() => document.fonts.ready);
			await page.screenshot({
				fullPage: true,
				path: `../../docs/evidence/v15/${route}.png`,
			});
			if (route === "login") {
				await page.getByRole("button", { name: "Show password" }).click();
				await expect(
					page.getByLabel("Password", { exact: true }),
				).toHaveAttribute("type", "text");
				await page.getByRole("button", { name: "Hide password" }).click();
				const settings = page.getByRole("button", { name: "Preferences" });
				await settings.click();
				await expect(page.getByRole("dialog")).toBeVisible();
				await page.keyboard.press("Escape");
				await expect(settings).toBeFocused();
				await page.locator("h1").click();
				await expect(
					page.getByRole("button", { name: "Sign in", exact: true }),
				).toBeDisabled();
				await expect(settings.locator("span")).toBeHidden();
				await expect(page.locator(".access-light")).toHaveCount(1);
				expect(
					await page
						.locator(".access-light")
						.evaluate((el) => getComputedStyle(el, "::after").animationName),
				).toBe("none");
				for (const width of [390, 768, 1024, 1280, 1440, 1920]) {
					await page.setViewportSize({
						width,
						height: width < 800 ? 844 : 900,
					});
					await expect(settings.locator("span")).toBeVisible({
						visible: width >= 850,
					});
					for (const colorScheme of ["light", "dark"] as const) {
						await page.emulateMedia({ colorScheme });
						await expect(page.locator("html")).toHaveCSS(
							"color-scheme",
							colorScheme,
						);
						expect(
							await page.evaluate(() => document.documentElement.scrollWidth),
						).toBeLessThanOrEqual(width);
						if (width === 1440 || width === 390)
							await page.screenshot({
								fullPage: true,
								path: `../../docs/evidence/v15/login-${width}-${colorScheme}.png`,
							});
					}
				}
				await page.emulateMedia({ colorScheme: "light" });
				await page.setViewportSize({ width: 360, height: 820 });
			}
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(360);
		}
		await page.goto(`${host}/admin/admin/access`);
		await expect(page.getByText("Access restricted")).toBeVisible();
		await page.goto(`${host}/app/projects`);
		await page.getByText("Project files", { exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "Private files" }),
		).toBeVisible();
		await page.locator('input[type="file"]').setInputFiles({
			name: "rejected.html",
			mimeType: "text/html",
			buffer: Buffer.from("synthetic"),
		});
		await page.locator('form button[type="submit"]').first().click();
		await expect(page.getByText(/Select a non-empty/)).toBeVisible();
		await page
			.getByText(/Select a non-empty/)
			.evaluate((el) =>
				el.scrollIntoView({ block: "center", behavior: "instant" }),
			);
		await page.screenshot({ path: "../../docs/evidence/v15/invalid-file.png" });
		let sends = 0,
			completions = 0;
		const objectUrl = `${host}/synthetic-object`;
		let release!: () => void;
		const pending = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route("**/api/v1/files/initiate", (route) => {
			expect(Object.keys(route.request().postDataJSON()).sort()).toEqual([
				"bytes",
				"checksum",
				"mime",
				"scope",
			]);
			return route.fulfill({ json: { id, url: objectUrl } });
		});
		await page.route(objectUrl, async (route) => {
			sends++;
			expect(route.request().method()).toBe("PUT");
			expect(route.request().headers()["if-none-match"]).toBe("*");
			if (sends === 1) {
				await pending;
				await route.abort().catch(() => {});
				return;
			}
			if (sends === 2) {
				await route.abort();
				return;
			}
			await route.fulfill({ status: 200, body: "" });
		});
		await page.route(`**/api/v1/files/${id}/complete`, (route) => {
			completions++;
			return route.fulfill({ json: { id, state: "quarantine" } });
		});
		await page
			.locator('input[type="file"]')
			.setInputFiles("public/academy-192.png");
		const submit = page.getByRole("button", { name: "Upload file" });
		await submit.click();
		await expect.poll(() => sends).toBe(1);
		await page.getByRole("button", { name: "Cancel upload" }).click();
		release();
		await expect(page.getByText(/Upload cancelled/)).toBeVisible();
		await submit.click();
		await expect(page.getByText(/Upload could not be confirmed/)).toBeVisible();
		expect(completions).toBe(0);
		await submit.click();
		await expect.poll(() => completions).toBe(1);
		expect(sends).toBe(3);
		await page.route(
			(url) =>
				fileList(url) &&
				url.searchParams.get("view") === "own" &&
				url.searchParams.get("scope") === id,
			(route) =>
				route.fulfill({
					json: {
						files: [
							{
								id,
								scope: id,
								state: "quarantine",
								bytes: 2000,
								checksum: "0".repeat(64),
								mime: "image/png",
								attached: false,
							},
						],
					},
				}),
		);
		await page.reload();
		await page.getByText("Project files", { exact: true }).click();
		await expect(page.getByText(/Awaiting admin review/)).toBeVisible();
		await expect(
			page.getByRole("button", { name: /Download|Attach/ }),
		).toHaveCount(0);
		await page
			.getByText(/Awaiting admin review/)
			.evaluate((el) =>
				el.scrollIntoView({ block: "center", behavior: "instant" }),
			);
		await page.screenshot({ path: "../../docs/evidence/v15/quarantine.png" });
		await page.goto(`${host}/app/profile`);
		await expect(page.getByLabel("Time zone")).toHaveValue("Africa/Lagos");
		const signOut = page
			.getByRole("banner")
			.getByRole("button", { name: "Sign out", exact: true });
		await expect(signOut).toBeVisible();
		await expect(signOut.locator("span")).toBeHidden();
		await expect(
			page
				.getByRole("main")
				.getByRole("button", { name: "Sign out", exact: true }),
		).toHaveCount(0);
		await page.setViewportSize({ width: 1280, height: 820 });
		await expect(signOut.locator("span")).toBeVisible();
		const header = page.getByRole("banner");
		for (const width of [320, 390, 768, 1024, 1280, 1440]) {
			await page.setViewportSize({ width, height: 820 });
			await expect(
				header.getByRole("button", { name: "Notifications" }),
			).toBeVisible();
			expect(
				await header.evaluate((el) => el.scrollWidth <= el.clientWidth),
			).toBe(true);
			if (width >= 960) {
				await expect(header.getByText("Search workspace")).toBeVisible();
				await expect(
					header.getByRole("link", { name: "Profile" }),
				).toBeVisible();
				await expect(
					page.locator("aside .desk-account, aside .rail-search"),
				).toHaveCount(0);
			}
			await header.screenshot({
				path: `../../docs/evidence/v15/header-${width}.png`,
				animations: "disabled",
			});
		}
		await header.getByRole("button", { name: "Notifications" }).click();
		await expect(
			page.getByRole("dialog", { name: "Notifications" }),
		).toBeVisible();
		await page.keyboard.press("Escape");
		await header.getByRole("button", { name: "Search" }).click();
		await expect(
			page.getByRole("combobox", { name: "Search workspace" }),
		).toBeVisible();
		await page.keyboard.press("Escape");
		await header.getByRole("button", { name: "Switch to dark mode" }).click();
		await expect(page.locator("html")).toHaveClass(/dark/);
		await header.getByRole("button", { name: "Switch to light mode" }).click();
		await expect(page.locator("html")).not.toHaveClass(/dark/);
		await page.setViewportSize({ width: 1280, height: 820 });
		const sidebar = page.getByRole("button", { name: "Toggle sidebar" });
		await expect(sidebar).toHaveText("");
		await expect(sidebar).toHaveAttribute("aria-expanded", "true");
		await sidebar.click();
		await expect(sidebar).toHaveAttribute("aria-expanded", "false");
		await page.reload();
		await expect(sidebar).toHaveAttribute("aria-expanded", "false");
		await sidebar.click();
		await expect(sidebar).toHaveAttribute("aria-expanded", "true");
		await page.setViewportSize({ width: 360, height: 820 });
		await page.evaluate(() => window.scrollTo(0, 0));
		await page.screenshot({
			fullPage: true,
			path: "../../docs/evidence/v15/profile.png",
		});
		role = "lead";
		await page.goto(`${host}/admin/lead/cohorts`);
		await expect(
			page.getByRole("heading", { name: "Invite members" }),
		).toBeVisible();
		const expired = page.getByText("Expired", { exact: true });
		await expect(expired).toBeVisible();
		await expired.evaluate((el) =>
			el.scrollIntoView({ block: "center", behavior: "instant" }),
		);
		await page.screenshot({ path: "../../docs/evidence/v15/invitations.png" });
		await page.route(`**/api/v1/roles/grants/${id}/suspend`, (route) => {
			expect(route.request().postDataJSON()).toEqual({
				reason: "Synthetic pause",
			});
			suspended = true;
			return route.fulfill({ json: { id } });
		});
		await page.getByRole("button", { name: "Current access" }).click();
		const suspend = page.getByRole("button", {
			name: "Suspend learner access",
		});
		await expect(suspend).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Suspend entire account" }),
		).toHaveCount(0);
		const reason = page
			.locator("form")
			.filter({ has: suspend })
			.getByLabel("Reason");
		await suspend.click();
		await expect(reason).toBeFocused();
		expect(suspended).toBe(false);
		await reason.fill("Synthetic pause");
		await suspend.click();
		const confirmation = page.getByRole("dialog");
		await expect(confirmation).toContainText("Other memberships stay active");
		const bounds = await confirmation.boundingBox();
		if (!bounds) throw Error("Missing suspension sheet");
		await page.mouse.move(180, bounds.y + 15);
		await page.mouse.down();
		await page.mouse.move(180, bounds.y + bounds.height * 0.85, { steps: 12 });
		await page.mouse.up();
		await expect(confirmation).toHaveCount(0);
		expect(suspended).toBe(false);
		await expect(reason).toHaveValue("Synthetic pause");
		await suspend.click();
		await confirmation.getByRole("button", { name: "Cancel" }).click();
		await expect(confirmation).toHaveCount(0);
		expect(suspended).toBe(false);
		await suspend.click();
		await confirmation
			.getByRole("button", { name: "Confirm", exact: true })
			.click();
		const paused = page.getByText("Suspended in this scope", { exact: true });
		await expect(paused).toBeVisible();
		expect(suspended).toBe(true);
		await expect(suspend).toHaveCount(0);
		await paused.evaluate((el) =>
			el.scrollIntoView({ block: "center", behavior: "instant" }),
		);
		await page.screenshot({
			path: "../../docs/evidence/v15/lead-suspension.png",
		});
		role = "admin";
		await page.goto(`${host}/admin/admin/access`);
		await expect(
			page.getByRole("heading", { name: "Current access" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Invitations", exact: true }),
		).toHaveCount(0);
		await expect(page.getByText("Active", { exact: true })).toBeVisible();
		await page
			.getByText("Active", { exact: true })
			.evaluate((el) =>
				el.scrollIntoView({ block: "center", behavior: "instant" }),
			);
		await page.screenshot({ path: "../../docs/evidence/v15/grants.png" });
		await page.getByRole("button", { name: "Inspect", exact: true }).click();
		await expect(
			page.getByRole("dialog", { name: "Scoped role grant" }),
		).toBeVisible();
		await page.keyboard.press("Escape");
		await page
			.getByRole("button", { name: "Invite users", exact: true })
			.click();
		await expect(
			page
				.getByRole("dialog", { name: "Invite users" })
				.getByRole("textbox", { name: "Email address", exact: true }),
		).toBeVisible();
		await page.getByRole("tab", { name: "Bulk invite" }).click();
		await expect(page.getByLabel("Email addresses")).toBeVisible();
		await page.getByRole("tab", { name: "History" }).click();
		await expect(page.getByText("Expired", { exact: true })).toBeVisible();
		await page.keyboard.press("Escape");
		await page.route("**/api/v1/me", (route) =>
			route.fulfill({ status: 401, json: {} }),
		);
		await page.reload();
		await expect(page.getByText(/session has expired/)).toBeVisible();
		await expect(page.getByText("demo@example.invalid")).toHaveCount(0);
		await page.screenshot({
			path: "../../docs/evidence/v15/session-ended.png",
		});
	} finally {
		await server.close();
	}
});
