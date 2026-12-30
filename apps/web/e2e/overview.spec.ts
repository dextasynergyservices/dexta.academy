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
		await page.route("**/api/v1/academic-tracks", (r) =>
			r.fulfill({
				json:
					role === "evaluator"
						? [
								{
									scope: id,
									version: id,
									title: "Engineering",
									author: true,
									grader: true,
									lead: false,
									lessons: [],
								},
							]
						: [],
			}),
		);
		await page.route("**/api/v1/reviews/queue", (r) =>
			r.fulfill({
				json: {
					assigned: 5,
					pending: 2,
					unverified: 1,
					staff: [],
					rows: [],
					total: 2,
				},
			}),
		);
		await page.route("**/api/v1/defence-sessions", (r) =>
			r.fulfill({
				json: [
					{
						team: id,
						name: "Studio team",
						project: "Showcase",
						cohort: "Test cohort",
						scopes: [id],
						starts: "2030-01-01T12:00:00.000Z",
					},
				],
			}),
		);
		await page.route("**/api/v1/defences", (r) => r.fulfill({ json: [] }));
		await page.route("**/api/v1/cohorts/*/dashboard?*", (r) =>
			r.fulfill({
				json: {
					asOf: new Date().toISOString(),
					active: 1,
					measured: 1,
					required: 4,
					completed: 3,
					present: 2,
					held: 3,
					pending: 0,
					oldest: null,
					support: 1,
					assessment: 85,
					assessed: 1,
					activity: [0, 2, 1, 3, 4, 5, 3],
					localSupport: true,
					canManage: role !== "mentor",
					next: null,
					items: [
						{
							id,
							name: "Test Student",
							total: 4,
							completed: 3,
							overdue: 0,
							blockers: 0,
							present: 2,
							held: 3,
							pending: 0,
							oldest: null,
							assessment: 82,
							paused: role === "lead" ? "2099-12-12T12:00:00.000Z" : null,
							pauseRevision: role === "lead" ? 1 : 0,
							support: [
								{
									id,
									kind: "inactive",
									evidence: new Date().toISOString(),
									state: "open",
									plan: "",
									revision: 1,
								},
							],
						},
					],
				},
			}),
		);
		await page.route("**/api/v1/mentor/questions", (r) =>
			r.fulfill({ json: [] }),
		);
		await page.route("**/api/v1/staff/totals", (r) =>
			r.fulfill({
				json: {
					total: 1,
					tracks: 1,
					measured: 1,
					average: 25,
					checks: 1,
					attention: 1,
				},
			}),
		);
		await page.route("**/api/v1/staff/audit**", (r) => {
			const params = new URL(r.request().url()).searchParams;
			const second = params.has("after");
			return r.fulfill({
				json: {
					items: [
						{
							id,
							actor: "Example Person",
							action: "workshop.create",
							scopeName: "Cohort 01 · Engineering",
							reason: second ? "Second page fixture" : "Training fixture",
							at: new Date().toISOString(),
						},
					],
					next:
						!second &&
						params.get("size") === "10" &&
						params.get("topic") === "workshop"
							? id
							: null,
				},
			});
		});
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
						{
							id: releases[0],
							cohortId: id,
							name: "Demo · Studio · Product Design",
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
		await page.route("**/api/v1/workshops/*", async (r) => {
			const calendar = {
				start: "2026-12-21",
				end: "2027-01-19",
				sessions: [],
				planned: [{ day: 7, label: "Design clinic" }],
			};
			if (r.request().method() === "GET")
				return r.fulfill({
					json:
						role === "mentor"
							? {
									...calendar,
									planned: [],
									sessions: [
										{
											id,
											scopes: [id],
											trackNames: ["Engineering", "Product Design"],
											plannedDay: 7,
											revision: 1,
											cancelled: false,
											editable: false,
											title: "Booking lab",
											facilitator: "Demo facilitator",
											location: "Studio",
											remote: false,
											starts: "2026-12-21T08:00:00.000Z",
											ends: "2026-12-21T10:00:00.000Z",
											agenda: "Check booking accessibility.",
										},
									],
								}
							: calendar,
				});
			const body = r.request().postDataJSON();
			expect(body.session.starts).toBe("2026-12-27T09:00:00.000Z");
			expect(body.scopes).toEqual([id]);
			return r.fulfill({
				json: {
					...calendar,
					planned: [],
					sessions: [
						{
							...body.session,
							id: body.id,
							scopes: [id],
							plannedDay: 7,
							revision: 1,
							cancelled: false,
							editable: true,
						},
					],
				},
			});
		});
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
				await expect(page.locator(".overview-metrics")).toContainText(
					"Checks awaiting review",
				);
				await expect(page.locator(".overview-metrics")).toContainText(
					"Learners with blockers or overdue work",
				);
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

			if (role === "evaluator") {
				await expect(page.locator(".evaluator-metrics b")).toHaveText([
					"2",
					"3",
					"1",
					"1",
				]);
				await expect(page.getByText("Upcoming defences")).toBeVisible();
				await expect(
					page
						.locator('main a[href*="/admin/evaluator/defence#scope="]')
						.first(),
				).toBeVisible();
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
				const workshop = page.locator(".workshop-list");
				await expect(
					workshop.getByText(/Engineering, Product Design/),
				).toBeVisible();
				await workshop.getByText("Agenda", { exact: true }).click();
				await expect(
					workshop.getByText("Check booking accessibility."),
				).toBeVisible();
				await page.route("**/api/v1/attendance/*", (r) =>
					r.fulfill({
						json: {
							canApprove: false,
							open: true,
							items: [
								{
									id,
									name: "Demo student",
									revision: 1,
									status: "pending",
									checkedIn: null,
									evidence: "",
									retrospective: "",
									reflection: { body: "I tested the form.", revision: 1 },
								},
							],
							next: null,
							followup: { summary: "Demo recap", assignment: id, revision: 1 },
							assignments: [{ id, title: "Workshop booking" }],
						},
					}),
				);
				await workshop
					.getByRole("button", { name: "Attendance", exact: true })
					.click();
				const roster = page.getByRole("dialog");
				await roster.getByText("Demo student").click();
				await expect(roster.getByText("I tested the form.")).toBeVisible();
				const state = roster.getByLabel("Attendance status");
				await expect(state.locator("option[value=equivalent]")).toHaveCount(0);
				for (const value of ["present", "absent", "excused", "proposed"])
					await state.selectOption(value);
				await expect(roster.locator("input[name=evidence]")).toHaveAttribute(
					"required",
					"",
				);
				await expect(
					roster.getByLabel("Reason", { exact: true }),
				).toHaveAttribute("required", "");
				await page.keyboard.press("Escape");
				await workshop
					.getByRole("button", { name: "Track summary and follow-up" })
					.click();
				await expect(roster.locator("select[name=assignment]")).toHaveValue(id);
				await page.keyboard.press("Escape");
				await expect(roster).toBeHidden();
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
			if (role === "mentor" || role === "admin" || role === "lead") {
				await page.goto(`http://127.0.0.1:5206/admin/${role}/reports`);
				await expect(page.locator(".report-metrics")).toContainText("75%");
				const compare = page.locator(".scope-comparison");
				if (role === "lead") {
					await compare.locator("summary").click();
					await compare.locator("select").selectOption(releases[0]);
					await expect(compare.getByText("75%", { exact: true })).toHaveCount(
						2,
					);
					await expect(
						compare.getByRole("button", { name: "Open full report" }),
					).toBeVisible();
					await checkLayout(page, "cohort-compare");
					await compare.locator("summary").click();
				} else if (role === "mentor") await expect(compare).toHaveCount(0);
				if (role === "mentor") {
					await expect(page.locator(".report-metrics")).toContainText("66.7%");
					await expect(page.getByRole("button", { name: /CSV/ })).toHaveCount(
						0,
					);
					await page.getByLabel("Find a learner by name").fill("Test");
					await page.locator("select[name=support]").selectOption("open");
					const filtered = page.waitForRequest((r) =>
						r.url().includes("support=open"),
					);
					await page.locator(".report-tools button[type=submit]").click();
					expect(new URL((await filtered).url()).searchParams.get("q")).toEqual(
						"Test",
					);
				}
				await expect(
					page.getByRole("button", { name: /Export active roster/ }),
				).toHaveCount(role === "mentor" ? 0 : 1);
				if (role === "lead") {
					await expect(
						page.getByRole("button", { name: "Export academic CSV" }),
					).toBeVisible();
					await expect(page.locator(".report-row")).toContainText("82%");
					await page.route("**/api/v1/staff/pauses/*", (r) =>
						r.fulfill({ json: { revision: 2 } }),
					);
					await page
						.getByText("Resume support checks", { exact: true })
						.first()
						.click();
					const resume = page
						.locator("details[open]")
						.filter({ hasText: "Resume support checks" });
					await resume.getByLabel("Reason").fill("Back in class");
					const request = page.waitForRequest((r) =>
						r.url().includes("/staff/pauses/"),
					);
					await resume
						.getByRole("button", { name: "Resume support checks" })
						.click();
					expect((await request).postDataJSON()).toMatchObject({
						until: null,
						revision: 1,
						reason: "Back in class",
					});
					await expect(page.locator(".report-metrics")).toBeVisible();
				}
				await page
					.locator("summary")
					.filter({ hasText: "No recent progress" })
					.click();
				await expect(page.getByLabel("Follow-up plan")).toBeVisible();
				await page.evaluate(() =>
					window.scrollTo({ top: 0, behavior: "instant" }),
				);
				await checkLayout(page, `${role}-reports`);
				await page.emulateMedia({
					colorScheme: "dark",
					reducedMotion: "reduce",
				});
				await checkLayout(page, `${role}-reports-dark`);
				await page.emulateMedia({
					colorScheme: "light",
					reducedMotion: "no-preference",
				});
				if (role === "admin") {
					await page.goto("http://127.0.0.1:5206/admin/admin/audit");
					await page.getByLabel("Category").selectOption("workshop");
					await page.locator(".audit-list summary").first().click();
					await expect(page.getByText("Training fixture")).toBeVisible();
					const pager = page.getByRole("navigation", { name: "Pagination" });
					await pager.getByLabel("Rows per page").selectOption("10");
					await pager.getByRole("button", { name: "Next page" }).click();
					await expect(pager).toContainText("Page 2");
					await expect(page.getByLabel("Category")).toHaveValue("workshop");
					await page.locator(".audit-list summary").first().click();
					await expect(page.getByText("Second page fixture")).toBeVisible();
					await pager.getByRole("button", { name: "Previous page" }).click();
					await expect(pager).toContainText("Page 1");
					await pager.getByLabel("Rows per page").selectOption("50");
					await expect(
						pager.getByRole("button", { name: "Next page" }),
					).toBeDisabled();
				}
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
		const picker = page.locator(".overview-switch .path-picker");
		await expect(picker).toContainText("Engineering");
		await picker.click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: /Product Design/ })
			.click();
		await expect(picker).toContainText("Product Design");
		await expect(page.locator(".overview-switch")).toContainText(
			"Demo · Studio",
		);
		await page.locator(".track-activity").first().click();
		await expect(
			page.getByRole("button", { name: /^Cohort and track/ }),
		).toContainText("Engineering");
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
		await page
			.getByRole("button", { name: "Schedule workshop", exact: true })
			.click();
		const editor = page.getByRole("dialog", { name: "Schedule workshop" });
		await expect(editor.getByLabel("Start date")).toHaveValue("2026-12-27");
		await editor.getByLabel("Start (WAT)", { exact: true }).fill("10:00");
		await editor.getByLabel("End (WAT)", { exact: true }).fill("11:00");
		await editor.getByLabel("Facilitator").fill("Demo facilitator");
		await editor.getByLabel("Location or remote instructions").fill("Studio");
		await editor.getByLabel("Agenda").fill("Practice");
		await editor.getByLabel("Reason").fill("Confirm session");
		await editor.getByRole("button", { name: "Save schedule" }).click();
		await expect(
			page.getByRole("button", { name: "Reschedule", exact: true }),
		).toBeVisible();
		await page.route("**/api/v1/attendance/*", (r) => {
			const row = {
				id,
				name: "Test Student",
				revision: 0,
				status: "pending",
				checkedIn: null,
				evidence: "",
				retrospective: "",
				reflection: { body: "I tested navigation.", revision: 1 },
			};
			if (r.request().method() === "POST") {
				const body = r.request().postDataJSON();
				expect(body).toMatchObject({
					revision: 0,
					status: "present",
					sessionRevision: 1,
					scope: id,
				});
				return r.fulfill({
					json: {
						...row,
						status: "present",
						revision: 1,
						checkedIn: new Date().toISOString(),
					},
				});
			}
			return r.fulfill({
				json: {
					canApprove: true,
					open: true,
					items: [row],
					next: null,
					followup: { summary: "", assignment: null, revision: 0 },
					assignments: [],
				},
			});
		});
		await page.getByRole("button", { name: "Attendance", exact: true }).click();
		const rosterDialog = page.getByRole("dialog", {
			name: "Workshop attendance",
		});
		await rosterDialog.getByText("Test Student").click();
		await expect(rosterDialog.getByText("I tested navigation.")).toBeVisible();
		await expect(
			rosterDialog.getByLabel("Private feedback for this learner"),
		).toHaveValue("");
		await rosterDialog.getByLabel("Attendance status").selectOption("present");
		await rosterDialog
			.getByLabel("Reason", { exact: true })
			.fill("Staff confirmation");
		await rosterDialog
			.getByRole("button", { name: "Record attendance" })
			.click();
		await expect(
			rosterDialog.locator("summary").filter({ hasText: "Test Student" }),
		).toContainText("Present");
		await page.route("**/api/v1/attendance/*/follow-up", (r) => {
			const body = r.request().postDataJSON();
			expect(body).toMatchObject({
				scope: id,
				summary: "Workshop recap",
				assignment: null,
			});
			return r.fulfill({
				json: { summary: body.summary, assignment: null, revision: 1 },
			});
		});
		await rosterDialog.getByText("Track summary and follow-up").click();
		await rosterDialog.getByLabel(/Everyone enrolled/).fill("Workshop recap");
		await rosterDialog.getByLabel("Publication reason").fill("Close workshop");
		await rosterDialog.getByRole("button", { name: "Publish summary" }).click();
		await expect(rosterDialog.getByText("Summary published")).toBeVisible();
		await page.setViewportSize({ width: 360, height: 780 });
		await expect
			.poll(() =>
				rosterDialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
			)
			.toBe(true);
	} finally {
		await server.close();
	}
});
