import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

test("role overviews show only relevant progress and fit narrow screens", async ({
	page,
}) => {
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5206, strictPort: true },
	});
	try {
		const id = crypto.randomUUID();
		const releases = Array.from({ length: 3 }, () => crypto.randomUUID());
		let role = "admin";
		await page.route("**/api/v1/me/activity", (r) =>
			r.fulfill({
				json: [{ action: "team.roster", at: new Date().toISOString() }],
			}),
		);
		let loads = 0;
		await page.route(/^https:\/\//, (r) => r.abort());
		await page.route("**/api/v1/me", (r) =>
			r.fulfill({
				json: {
					id,
					email: "actor@example.invalid",
					name: "Example Person",
					locale: "en",
					timezone: "Africa/Lagos",
					enabledMfa: true,
					verifiedMfa: true,
					requiresMfa: true,
					grants: [{ id, role, scope: id, label: "Cohort 01" }],
				},
			}),
		);
		await page.route("**/api/v1/staff", (r) =>
			r.fulfill({
				json: {
					scopes: [
						{
							id,
							cohortId: id,
							name: "Engineering",
							canManage: role !== "mentor",
						},
					],
					deadlines: [
						{
							id: releases[0],
							title: "Knowledge check",
							track: "Cohort 01 · Engineering",
							due: new Date(Date.now() + 3600000).toISOString(),
							task: false,
						},
					],
					workshops: [
						{
							id,
							cohort: "Cohort 01",
							label: "Design clinic",
							date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
						},
					],
				},
			}),
		);
		await page.route("**/api/v1/activities?*", (r) =>
			r.fulfill({
				json: {
					start: "2026-12-21",
					end: "2027-01-19",
					version: id,
					lessons: [],
					activities: ["open", "scheduled", "closed"].map((status, i) => ({
						id: releases[i],
						lesson: crypto.randomUUID(),
						scope: id,
						version: id,
						title: [
							"JavaScript challenge",
							"Design practice",
							"Capstone report",
						][i],
						revision: 1,
						status,
						overridden: false,
						reason: null,
						opens: "2026-12-21T08:00:00Z",
						due: "2026-12-21T16:00:00Z",
						closes: "2026-12-21T18:00:00Z",
						required: true,
						attempts: 1,
						minutes: null,
						upcoming: true,
						late: "allow",
						ai: "guided",
						visibility: "on-review",
					})),
				},
			}),
		);
		await page.route("**/api/v1/enrollments?*", (r) => {
			loads++;
			return r.fulfill({
				json: {
					activity: Array.from({ length: 7 }, (_, i) => ({
						date: `2026-12-${14 + i}`,
						confirmed: i,
					})),
					items: [
						{
							id,
							scope: id,
							name: "Test Student",
							track: "Software Engineering",
							cohort: "Cohort 01",
							state: "active",
							revision: 1,
							canManage: false,
							canTransfer: false,
							summary: {
								total: 12,
								completed: 3,
								overdue: 1,
								blockers: 2,
								pendingReview: role === "admin" ? 1 : 0,
							},
						},
					],
					next: null,
				},
			});
		});
		for (role of ["admin", "mentor", "lead", "evaluator", "talent"]) {
			const before = loads;
			await page.goto(`http://127.0.0.1:5206/admin/${role}/overview`);
			await expect(page.locator("main h1")).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Quick access" }),
			).toHaveCount(0);
			if (["admin", "mentor", "lead"].includes(role)) {
				await expect(
					page
						.locator(role === "mentor" ? ".support-entry" : ".overview-metrics")
						.getByText(/25%/),
				).toBeVisible();
				if (role === "lead")
					await expect(
						page.getByRole("heading", { name: "Program health" }),
					).toBeVisible();
				else
					await expect(
						page.locator(".support-entry").getByText("Test Student"),
					).toBeVisible();
			} else {
				await expect(page.getByText("Test Student")).toHaveCount(0);
				expect(loads).toBe(before);
			}

			if (role === "mentor") {
				await expect(
					page.getByRole("heading", { name: "Questions from learners" }),
				).toBeVisible();
				await expect(
					page.getByRole("heading", { name: "Design clinic" }),
				).toBeVisible();
				await expect(
					page.getByRole("link", { name: /Follow up/ }),
				).toHaveAttribute("href", new RegExp(id));
			} else if (role === "lead" || role === "admin")
				await expect(
					page.getByRole("heading", {
						name:
							role === "admin" ? "Upcoming releases" : "Curriculum releases",
					}),
				).toBeVisible();
			for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
				await page.setViewportSize({ width, height: 844 });
				expect(
					await page.evaluate(() => document.documentElement.scrollWidth),
				).toBeLessThanOrEqual(width);
				if ([360, 768, 1280].includes(width))
					await page.screenshot({
						path: `../../docs/evidence/v15/overview-${role}-${width}.png`,
						fullPage: true,
						animations: "disabled",
					});
			}
			if (role === "admin") {
				await expect(
					page.getByRole("heading", { name: "Review queue" }),
				).toBeVisible();
				await expect(
					page.getByRole("link", { name: "Open queue" }),
				).toHaveAttribute("href", /admin\/admin\/reviews/);
				await expect(
					page.getByRole("link", { name: /JavaScript challenge/ }),
				).toHaveAttribute("href", /activity=/);
				const entry = page.locator(".support-entry");
				await entry.hover();
				await expect(entry).toHaveCSS("background-color", /rgb\(/);
				await page.screenshot({
					path: "../../docs/evidence/v15/admin-support-hover.png",
					animations: "disabled",
				});
				await entry.focus();
				await expect(entry).toBeFocused();
			}
			if (role === "talent") {
				await page.getByRole("link", { name: "All candidates" }).click();
				await expect(
					page.getByRole("heading", { name: "Candidate review pool" }),
				).toBeVisible();
				await page.goto("http://127.0.0.1:5206/admin/talent/evidence");
				await expect(
					page.getByRole("heading", { name: "Panel recommendation" }),
				).toBeVisible();
				expect(loads).toBe(before);
			}
			if (role === "mentor") {
				await page.getByRole("link", { name: "Open workshop" }).click();
				await expect(
					page.getByRole("heading", { name: "This week" }),
				).toBeVisible();
				await page.getByText("Design clinic").click();
				await expect(page.getByRole("dialog")).toHaveCount(0);
				await expect(
					page.getByRole("button", { name: /Design clinic/ }),
				).toHaveCount(0);
				await expect(page).toHaveURL(/mentor\/workshops/);
				await checkLayout(page, "mentor-agenda");
				await page.emulateMedia({
					colorScheme: "dark",
					reducedMotion: "reduce",
				});
				await checkLayout(page, "mentor-agenda-dark");
				await page.emulateMedia({
					colorScheme: "light",
					reducedMotion: "no-preference",
				});
				await page.getByRole("button", { name: /Knowledge check/ }).click();
				await expect(
					page.getByRole("heading", { name: "Access restricted" }),
				).toBeVisible();
				await page.getByRole("link", { name: "Return to workspace" }).click();
				await expect(
					page.locator(".support-entry").getByText("Test Student"),
				).toBeVisible();
				expect(loads).toBe(before + 2);
			}
			await page.goto(`http://127.0.0.1:5206/admin/${role}/settings`);
			await expect(page.locator(".account-summary")).toContainText(
				"Example Person",
			);
			await expect(page.locator(".profile-settings")).toBeVisible();
			if (role === "admin" || role === "lead") {
				await expect(
					page.getByRole("heading", { name: "Audit activity" }),
				).toBeVisible();
				await expect(page.getByText("Team assignment changed")).toBeVisible();
			} else {
				await expect(
					page.getByRole("heading", { name: "My preferences" }),
				).toBeVisible();
				await expect(
					page.getByRole("button", { name: "Switch", exact: true }),
				).toBeVisible();
			}
			await checkLayout(page, `${role}-preferences`);
		}
		role = "lead";
		await page.goto("http://127.0.0.1:5206/admin/lead/overview");
		await page.locator(".track-activity").first().click();
		await expect(
			page.getByRole("combobox", { name: "Cohort and track" }),
		).toHaveValue(id);
		role = "admin";
		await page.route("**/api/v1/files", (r) =>
			r.fulfill({ json: { files: [] } }),
		);
		await page.goto("http://127.0.0.1:5206/admin/admin/overview");
		await page.route("**/api/v1/staff/review-oversight", (r) => {
			const { filter } = r.request().postDataJSON();
			const rows = [false, true]
				.map((reviewed, i) => ({
					id: releases[i],
					enrollment: id,
					title: reviewed ? "Design exercise" : "Practice challenge",
					name: "Test Student",
					submitted: new Date().toISOString(),
					reviewed,
				}))
				.filter(
					(x) => filter === "all" || x.reviewed === (filter === "reviewed"),
				);
			return r.fulfill({ json: { rows, total: rows.length } });
		});
		await page.getByRole("link", { name: "Open queue" }).click();
		await expect(
			page.getByRole("button", { name: /Practice challenge/ }),
		).toBeVisible();
		await checkLayout(page, "admin-queue");
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await checkLayout(page, "admin-queue-dark");
		await page.emulateMedia({
			colorScheme: "light",
			reducedMotion: "no-preference",
		});
		await page.getByRole("button", { name: "Reviewed", exact: true }).click();
		await expect(
			page.getByRole("button", { name: /Practice challenge/ }),
		).toHaveCount(0);
		await page.getByRole("button", { name: /Design exercise/ }).click();
		await expect(
			page.getByRole("link", { name: "View learner" }),
		).toHaveAttribute("href", new RegExp(id));
		await page.getByRole("button", { name: /Review queue/ }).click();
		await page.getByRole("button", { name: "Review tools" }).click();
		await page
			.getByRole("dialog")
			.locator("summary")
			.filter({ hasText: "Pending reviews" })
			.click();
		await expect(
			page.getByRole("heading", { name: "Pending reviews" }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: /Test Student/ }),
		).toHaveAttribute("href", new RegExp(id));
		await page.keyboard.press("Escape");
		await page.goBack();
		await page.getByRole("link", { name: /JavaScript challenge/ }).click();
		await expect(page.locator(`#release-${releases[0]}`)).toBeFocused();
		await page.locator(".release-summary strong").first().click();
		await expect(
			page.locator(".release-line [aria-expanded],.release-line .time-grid"),
		).toHaveCount(0);
		await checkLayout(page, "admin-calendar");
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await checkLayout(page, "admin-calendar-dark");
		await page.emulateMedia({
			colorScheme: "light",
			reducedMotion: "no-preference",
		});
		await page.getByRole("button", { name: "Attendance", exact: true }).click();
		await expect(
			page.getByRole("dialog", { name: "Workshop attendance" }),
		).toBeVisible();
	} finally {
		await server.close();
	}
});
