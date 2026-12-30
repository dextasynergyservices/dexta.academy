import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

test("learning resumes from pending confirmations without exposing future content", async ({
	page,
	context,
}) => {
	// One continuous journey covers three tracks, offline recovery and two staff calendars.
	test.setTimeout(160_000);
	await page.clock.setFixedTime(new Date("2026-12-21T10:00:00Z"));
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5203, strictPort: true },
	});
	try {
		const id = crypto.randomUUID();
		let scope = crypto.randomUUID(),
			version = crypto.randomUUID(),
			enrollment = crypto.randomUUID(),
			resource = crypto.randomUUID(),
			lesson = crypto.randomUUID();
		let title = "Functions and scope",
			track = "Engineering",
			course = "JavaScript fundamentals",
			moduleName = "Logic";
		const prior = crypto.randomUUID();
		const other = crypto.randomUUID();
		const cohort = "Cohort 01";
		const release = {
			id: crypto.randomUUID(),
			lesson,
			title,
			scope,
			version,
			revision: 1,
			status: "open",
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
		};
		const schedule = {
			start: "2026-12-21",
			end: "2027-01-19",
			version,
			activities: [release],
		};
		let closed = false;
		let syncs = 0;
		let role = "learner";
		await page.route(/^https:\/\//, (r) => r.abort());
		await page.route("**/api/v1/**", (r) => {
			const path = new URL(r.request().url()).pathname;
			if (path.endsWith("/teams") || path.endsWith("/projects"))
				return r.fulfill({ json: [] });
			if (path.endsWith("/me"))
				return r.fulfill({
					json: {
						id,
						email: "actor@example.invalid",
						name: "Example",
						locale: "en",
						timezone: "Africa/Lagos",
						enabledMfa: true,
						verifiedMfa: true,
						requiresMfa: false,
						grants: [{ id, scope, role, label: track }],
					},
				});
			if (path.endsWith("/enrollments"))
				return r.fulfill({ json: { items: [], next: null } });
			if (path.endsWith("/staff"))
				return r.fulfill({
					json: {
						scopes: [{ id: scope, cohortId: id, name: track, canManage: true }],
					},
				});
			if (path.endsWith("/activities"))
				return r.fulfill({
					json: {
						...schedule,
						lessons: [
							{ id: lesson, title },
							{ id: resource, title: "Another lesson" },
						],
					},
				});
			if (path.endsWith("/assessments")) return r.fulfill({ json: [] });
			if (path.endsWith("/learning"))
				return r.fulfill({
					json: {
						paths: [
							{ id: enrollment, track, cohort, version },
							{ id: other, track: "Design", cohort, version },
						],
					},
				});
			if (path.endsWith("/sync")) {
				if (closed)
					return r.fulfill({
						status: 409,
						json: {
							code: "ACTIVITY_CLOSED",
							message: "Closed",
							requestId: crypto.randomUUID(),
						},
					});
				expect(r.request().postDataJSON().changes[0].action).toBe("confirm");
				syncs++;
				return r.fulfill({ json: { ok: true } });
			}
			if (path.endsWith(enrollment) || path.endsWith(other))
				return r.fulfill({
					headers: { etag: `"lesson-${syncs}"` },
					json: {
						...schedule,
						revision: 2,
						enrollment: path.endsWith(other) ? other : enrollment,
						scope,
						cohort,
						track: path.endsWith(other) ? "Design" : track,
						title: `${track} foundations`,
						lessons: [
							...(track === "Product"
								? [
										{
											id: prior,
											title: "Completed orientation",
											module: moduleName,
											courseId: id,
											moduleId: scope,
											course,
											duration: 10,
											locked: true,
											complete: true,
											objectives: "Overview",
											instructions: "—",
											practice: "—",
											evidence: "—",
											discussion: "",
											prerequisites: [],
											resources: [],
										},
									]
								: []),
							{
								id: lesson,
								title,
								module: moduleName,
								courseId: id,
								moduleId: scope,
								course,
								duration: 35,
								locked: false,
								complete: false,
								checkState: track === "Product" ? "review" : undefined,
								objectives: "Identify local scope",
								instructions: "Read the example.",
								practice: "Try a function",
								evidence: "Share your observations",
								discussion: "",
								prerequisites: [],
								resources: [
									{
										id: resource,
										title: "Practice notes",
										text: "Private reading",
										required: true,
										creator: "Academy",
										section: "",
										reviewed: "2026-12-21",
										duration: 10,
									},
								],
							},
						],
						progress: syncs
							? [
									{
										lesson,
										resource,
										revision: 1,
										visited: false,
										confirmed: true,
									},
								]
							: [],
						reflections: [],
						notices: [],
						events: [
							{ label: "Deadline", day: 2, workshop: false },
							{ label: "Workshop", day: 7, workshop: true },
						],
					},
				});
			return r.abort();
		});
		const reflections = new Map<string, { body: string; revision: number }>();
		const key = (url: string) => new URL(url).pathname.split("/").at(-2) ?? "";
		await page.route("**/api/v1/attendance/*/history", (r) =>
			r.fulfill({
				json: [
					{
						id,
						title: "Demo clinic",
						starts: "2026-12-20T09:00:00Z",
						status: "equivalent",
						credited: true,
						required: 3,
						canReflect: true,
						checkedIn: null,
						retrospective: "Staff workshop feedback",
						reflection: reflections.get(key(r.request().url())) ?? null,
					},
				],
			}),
		);
		await page.route("**/api/v1/attendance/*/reflection", (r) => {
			const body = r.request().postDataJSON();
			expect(body.workshop).toBe(id);
			const enrollmentKey = key(r.request().url());
			expect(body.revision).toBe(reflections.get(enrollmentKey)?.revision ?? 0);
			const reflection = { body: body.body, revision: body.revision + 1 };
			reflections.set(enrollmentKey, reflection);
			return r.fulfill({ json: reflection });
		});
		await page.route("**/api/v1/workshops/*/itinerary", (r) =>
			r.fulfill({
				json: [
					{
						id,
						revision: 1,
						title: "Demo clinic",
						remote: false,
						location: "Studio",
						starts: "2026-12-20T09:00:00Z",
						ends: "2026-12-20T12:00:00Z",
						facilitator: "Demo mentor",
						agenda: "Practice and critique",
						summary: "Review the exercise",
						assignment: null,
					},
				],
			}),
		);
		await page.route(`**/api/v1/workshops/${scope}`, (r) =>
			r.fulfill({
				json: {
					start: "2026-12-21",
					end: "2027-01-19",
					planned: [{ label: "Studio", day: 7 }],
					sessions: [],
				},
			}),
		);
		await page.goto("http://127.0.0.1:5203/app/home");
		await expect(
			page.getByRole("heading", { name: "Today’s plan" }),
		).toBeVisible();
		await expect(page.locator(".daily-plan .plan-line").first()).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Resume lesson" }),
		).toBeVisible();
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 844 });
			await page.emulateMedia({
				colorScheme: width === 390 || width === 1440 ? "dark" : "light",
			});
			await page.evaluate(() => document.fonts.ready);
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(width);
			if ([390, 1280].includes(width))
				await page.screenshot({
					path: `../../docs/evidence/v15/learning-${width}.png`,
					fullPage: true,
				});
		}
		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByRole("button", { name: /Switch track/ }).click();
		await expect(page.getByRole("dialog").getByText("Design")).toBeVisible();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: /Design/ })
			.click();
		await expect(
			page.getByRole("button", { name: /Switch track.*Design/ }),
		).toBeVisible();
		await page.reload();
		await expect(
			page.getByRole("button", { name: /Switch track.*Design/ }),
		).toBeVisible();
		await page.goto("http://127.0.0.1:5203/app/profile");
		const history = page.locator(".workshop-history");
		await history.getByText("Approved equivalent", { exact: true }).click();
		await expect(history.getByText("Staff workshop feedback")).toBeVisible();
		await history.getByRole("textbox").fill("I tested my prototype.");
		await history.getByRole("button", { name: "Save reflection" }).click();
		await expect(
			history.getByRole("button", { name: "Save changes" }),
		).toBeDisabled();
		await page.reload();
		await history.getByText("Demo clinic").click();
		await expect(history.getByRole("textbox")).toHaveValue(
			"I tested my prototype.",
		);
		await checkLayout(page, "learner-reflection");
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await checkLayout(page, "learner-reflection-dark");
		await page.emulateMedia({
			colorScheme: "light",
			reducedMotion: "no-preference",
		});
		await page.getByRole("button", { name: /Switch track.*Design/ }).click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: /Engineering/ })
			.click();
		await expect(
			page.getByRole("button", { name: /Switch track.*Engineering/ }),
		).toBeVisible();
		await history.getByText("Demo clinic").click();
		await expect(history.getByRole("textbox")).toHaveValue("");
		await history.getByRole("textbox").fill("I tested my implementation.");
		await history.getByRole("button", { name: "Save reflection" }).click();
		await expect(
			history.getByRole("button", { name: "Save changes" }),
		).toBeDisabled();
		await page.goto("http://127.0.0.1:5203/app/home");
		for (const heading of [
			"Track leaderboard",
			"Your team project",
			"Next physical class",
		])
			await expect(page.getByRole("heading", { name: heading })).toBeVisible();
		await expect(page.getByText("Workshop", { exact: true })).toBeVisible();
		for (const [button, heading] of [
			["Full ranking", "Track leaderboard"],
			["Open workspace", "Team workspace"],
			["View calendar", "Calendar"],
			["View all", "Activities"],
		]) {
			await page.getByRole("button", { name: button, exact: true }).click();
			await expect(
				page.getByRole("heading", { name: heading, level: 1 }),
			).toBeVisible();
			if (heading === "Calendar") {
				await page.getByText("Workshop", { exact: true }).click();
				await expect(page.getByRole("dialog")).toHaveCount(0);
				await expect(
					page.getByRole("button", { name: /Workshop/ }),
				).toHaveCount(0);
				await checkLayout(page, "learner-agenda");
				await page.getByText("Demo clinic", { exact: true }).click();
				const workshop = page.locator(".workshop-reflection");
				await expect(workshop.getByRole("textbox")).toHaveValue(
					"I tested my implementation.",
				);
				await workshop.getByRole("textbox").fill("I tested on mobile.");
				await workshop.getByRole("button", { name: "Save changes" }).click();
				await expect(
					workshop.getByRole("button", { name: "Save changes" }),
				).toBeDisabled();
				await checkLayout(page, "calendar-reflection");
				await page.emulateMedia({
					colorScheme: "dark",
					reducedMotion: "reduce",
				});
				await checkLayout(page, "calendar-reflection-dark");
				await page.emulateMedia({
					colorScheme: "light",
					reducedMotion: "no-preference",
				});
				await expect(page.getByText("Practice and critique")).toBeVisible();
				await expect(page.getByText("Review the exercise")).toBeVisible();
				const download = page.waitForEvent("download");
				await page
					.getByRole("button", { name: /Save calendar reminder/ })
					.click();
				expect((await download).suggestedFilename()).toBe("dexta-workshop.ics");
			}
			await page.getByRole("button", { name: "Home", exact: true }).click();
		}
		await page.getByRole("button", { name: "Curriculum", exact: true }).click();
		const search = page.getByRole("searchbox");
		await search.fill("not in this course");
		await expect(
			page.getByText("No lessons match these filters."),
		).toBeVisible();
		await search.clear();
		await page.getByRole("button", { name: "Filter", exact: true }).click();
		await page.getByLabel("Lesson status").selectOption("closed");
		await page.getByRole("button", { name: "Show lessons" }).click();
		await expect(
			page.getByText("No lessons match these filters."),
		).toBeVisible();
		await page.getByRole("button", { name: "Clear filters" }).click();
		await expect(
			page.getByRole("heading", { name: "JavaScript fundamentals" }),
		).toBeVisible();
		await page.screenshot({
			path: "../../docs/evidence/v15/curriculum-mobile.png",
			fullPage: true,
			animations: "disabled",
		});
		await page.keyboard.press("Control+k");
		const palette = page.getByRole("combobox", { name: "Search workspace" });
		await palette.fill("javascript");
		await expect(
			page.getByRole("option", { name: /JavaScript fundamentals/ }),
		).toBeVisible();
		await palette.fill("Functions");
		await page.getByRole("option", { name: /Functions and scope/ }).click();
		await expect(page).toHaveURL(new RegExp(`/app/learn#${lesson}`));
		await expect(
			page.getByRole("button", { name: "Read notes" }),
		).toBeVisible();
		await page.goto("http://127.0.0.1:5203/app/home");
		await page.getByRole("button", { name: "Resume lesson" }).click();
		await page.getByRole("button", { name: "Read notes" }).click();
		await expect(page.getByText("Private reading")).toBeVisible();
		await page.getByRole("button", { name: "Done", exact: true }).click();
		await page.reload();
		await page.getByRole("button", { name: "Read notes" }).click();
		await expect(page.getByText("Private reading")).toBeVisible();
		await page.getByRole("button", { name: "Done", exact: true }).click();
		await context.setOffline(true);
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await page.getByRole("button", { name: "Read notes" }).click();
		await expect(page.getByText("Private reading")).toBeVisible();
		await page.getByRole("button", { name: "Done", exact: true }).click();
		await expect(page.getByText(/Offline ·/)).toBeVisible();
		await page
			.getByRole("checkbox", { name: "I have studied the resources." })
			.click();
		await expect(page.getByText(/Pending sync/)).toBeVisible();
		expect(syncs).toBe(0);
		await context.setOffline(false);
		await expect(
			page.getByRole("checkbox", { name: "I have studied the resources." }),
		).toBeChecked();
		expect(syncs).toBe(1);
		for (const [label, topic, subject, unit] of [
			["Product", "Interview planning", "Customer discovery", "Research"],
			["Graphic Design", "Contrast and hierarchy", "Typography", "Composition"],
		]) {
			track = label;
			title = topic;
			course = subject;
			moduleName = unit;
			syncs = 0;
			version = crypto.randomUUID();
			enrollment = crypto.randomUUID();
			scope = crypto.randomUUID();
			lesson = crypto.randomUUID();
			resource = crypto.randomUUID();
			Object.assign(release, { title, version, scope, lesson });
			schedule.version = version;
			await page.goto("http://127.0.0.1:5203/app/learn");
			await page.reload();
			await expect(
				page.getByRole("heading", { name: label, exact: true }),
			).toBeVisible();
			await expect(page.getByText("Functions and scope")).toHaveCount(0);
			if (track === "Product") await checkLayout(page, "learn");
			await page.screenshot({
				path: "../../docs/evidence/v15/learn-week-mobile.png",
				fullPage: true,
				animations: "disabled",
			});
			await page.getByRole("button", { name: "Calendar", exact: true }).click();
			await page.getByRole("button", { name: "Next month" }).click();
			await page.getByRole("button", { name: "Previous month" }).click();
			await page
				.getByRole("button", { name: /December 21|21 December/ })
				.click();
			if (track === "Product") await checkLayout(page, "calendar");
			await page.screenshot({
				path: "../../docs/evidence/v15/calendar-mobile.png",
				fullPage: true,
				animations: "disabled",
			});
			await expect(page.getByRole("heading", { name: topic })).toBeVisible();
			await page
				.getByRole("button", { name: "Curriculum", exact: true })
				.click();
			await expect(page.getByText("v2", { exact: true })).toBeVisible();
			if (track === "Product") {
				await search.fill("Completed orientation");
				await expect(page.locator(".course-link")).toBeDisabled();
				await search.clear();
			}
			await page
				.getByRole("button", {
					name: track === "Product" ? "Continue course" : "Open course",
				})
				.click();
			await expect(
				page.getByRole("heading", { name: topic, exact: true }),
			).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Lesson outline" }),
			).toBeVisible();
			await expect(
				page.getByRole("button", { name: "My learning" }),
			).toBeVisible();
			await page.reload();
			await expect(
				page.getByRole("heading", { name: topic, exact: true }),
			).toBeVisible();
			await page.getByRole("button", { name: "My learning" }).click();
			await page
				.getByRole("button", { name: "Continue learning", exact: true })
				.click();
			await expect(
				page.getByRole("heading", { name: topic, exact: true }),
			).toBeVisible();
			await page
				.getByRole("button", { name: "Open practice challenge" })
				.click();
			await expect(page).toHaveURL(/\/app\/projects#/);
			await page.getByRole("button", { name: "Team", exact: true }).click();
			await expect(
				page.getByRole("button", { name: "Open challenge" }),
			).toHaveCount(0);
			await page
				.getByRole("button", { name: "Individual", exact: true })
				.click();
			await page
				.getByRole("button", { name: "Open challenge" })
				.first()
				.click();
			await expect(page.getByLabel("Practice reflection")).toBeVisible();
			await expect(page).toHaveURL(/\/app\/projects#/);
			await page
				.getByRole("dialog")
				.getByRole("link", { name: "Open lesson" })
				.click();
			await expect(
				page.getByRole("heading", { name: "Lesson outline" }),
			).toBeVisible();
			await page.setViewportSize({ width: 1280, height: 920 });
			if (track === "Product") await checkLayout(page, "lesson");
			await page.screenshot({
				path: "../../docs/evidence/v15/lesson-wide.png",
				animations: "disabled",
				fullPage: true,
			});
			await page.setViewportSize({ width: 390, height: 844 });
			await page.screenshot({
				path: "../../docs/evidence/v15/lesson-direct.png",
				animations: "disabled",
				fullPage: true,
			});
			await expect(
				page.getByRole("button", { name: "Next lesson" }),
			).toBeDisabled();
			await expect(page.getByText(new RegExp(subject))).toBeVisible();
			if (track === "Product")
				await expect(
					page.getByText("Pending review", { exact: true }),
				).toBeVisible();
			await page.getByRole("button", { name: "Read notes" }).click();
			await expect(page.getByText("Private reading")).toBeVisible();
			await page.getByRole("button", { name: "Done", exact: true }).click();
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(390);
		}
		closed = true;
		await context.setOffline(true);
		await expect(page.getByText(/Offline ·/)).toBeVisible();
		await page
			.getByRole("checkbox", { name: "I have studied the resources." })
			.click();
		await expect(page.getByText(/Pending sync/)).toBeVisible();
		await context.setOffline(false);
		await expect(page.getByText(/This activity has closed/)).toBeVisible();
		await expect(page.getByText(/Pending sync/)).toBeVisible();
		await expect(page.getByRole("button", { name: "Completed" })).toHaveCount(
			0,
		);
		version = crypto.randomUUID();
		release.version = version;
		schedule.version = version;
		await page.reload();
		await expect(page.getByText(/Your pathway changed/)).toBeVisible();
		await expect(page.getByText(/Pending sync/)).toHaveCount(0);
		role = "lead";
		release.opens = "2026-12-21T08:35:00Z";
		await page.goto("http://127.0.0.1:5203/admin/lead/calendar");
		await expect(
			page.getByRole("button", { name: /^Cohort and track/ }),
		).toContainText(track);
		await checkLayout(page, "lead-calendar");
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await checkLayout(page, "lead-calendar-dark");
		await page.emulateMedia({
			colorScheme: "light",
			reducedMotion: "no-preference",
		});
		await page.getByRole("button", { name: "Filter", exact: true }).click();
		await page
			.getByRole("searchbox", { name: "Find an activity" })
			.fill("unmatched");
		await expect(page.getByText("No matching activities.")).toBeVisible();
		await page.getByRole("button", { name: "Clear filters" }).click();
		await checkLayout(page, "lead-releases");
		const row = page.locator(".release-line").first();
		await expect(row.getByRole("button")).toHaveCount(1);
		for (const part of ["strong", "time", ".list-pill"]) {
			await row.locator(part).click();
			await expect(row.locator("[aria-expanded],.time-grid")).toHaveCount(0);
			await expect(page.getByRole("dialog")).toHaveCount(0);
		}
		await page
			.getByRole("combobox", { name: "Release options" })
			.selectOption(release.id);
		for (const name of ["Close activity", "Grant access window"]) {
			await page.getByRole("button", { name, exact: true }).click();
			const dialog = page.getByRole("dialog");
			await expect(dialog.getByText(title, { exact: true })).toBeVisible();
			await expect(dialog.getByLabel("Reason")).toBeVisible();
			if (name === "Close activity") {
				await expect(
					dialog.getByText(/Learners will not be able/),
				).toBeVisible();
				await checkLayout(page, "confirm-close");
				await page.route("**/api/v1/releases/*/close", (r) =>
					r.fulfill({ status: 409, json: {} }),
				);
				await dialog.getByLabel("Reason").fill("End of review period");
				await dialog.getByRole("button", { name: "Confirm close" }).click();
				await expect(
					dialog.getByRole("button", { name: "Reload schedule" }),
				).toBeVisible();
			}
			if (name === "Grant access window") {
				await expect(dialog.getByLabel("Opens", { exact: true })).toHaveValue(
					"2026-12-21T09:35",
				);
				await checkLayout(page, "release-access");
			}
			await page.keyboard.press("Escape");
			await expect(dialog).toHaveCount(0);
		}
		await page.getByRole("button", { name: "Schedule", exact: true }).click();
		await expect(
			page.getByRole("dialog", { name: "Schedule activity" }),
		).toBeVisible();
		await checkLayout(page, "schedule-activity");
		await page.getByRole("dialog").getByText("Release options").click();
		await page.getByLabel("Cohort day").fill("7");
		await checkLayout(page, "release-editor");
		await expect(page.getByLabel("Opens", { exact: true })).toHaveValue(
			"2026-12-27T09:00",
		);
		role = "admin";
		release.status = "closed";
		await page.goto(
			`http://127.0.0.1:5203/admin/admin/calendar#scope=${scope}`,
		);
		await page.setViewportSize({ width: 390, height: 844 });
		await row.locator("strong").click();
		await expect(row.getByRole("button")).toHaveCount(1);
		await expect(row.locator("[aria-expanded],.time-grid")).toHaveCount(0);
		await page.getByRole("button", { name: "Reopen", exact: true }).click();
		const reopen = page.getByRole("dialog", { name: "Open activity" });
		await expect(
			reopen.getByRole("button", { name: "Confirm open" }),
		).toBeVisible();
		await expect(reopen.getByText(title, { exact: true })).toBeVisible();
		await expect(reopen.getByLabel("Reason")).toHaveAttribute("required", "");
		await checkLayout(page, "admin-reopen");
	} finally {
		await context.setOffline(false);
		await server.close();
	}
});
