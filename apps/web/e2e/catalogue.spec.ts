import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

test("staff catalogue supports deep links, responsive editing and duplicate feedback", async ({
	page,
}) => {
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5202, strictPort: true },
	});
	try {
		const id = "00000000-0000-4000-8000-000000000006";
		const trackId = "00000000-0000-4000-8000-000000000021";
		const program = {
			id,
			code: "ACADEMY",
			name: "DEXTA Academy",
			description: "",
			archived: false,
			revision: 1,
			competencies: [],
			activeVersion: null,
			trackCount: 3,
			programId: null,
		};
		const track = {
			...program,
			id: trackId,
			programId: id,
			code: "ENG",
			name: "Engineering",
			competencies: ["Testing"],
			moduleCount: 5,
			learnerCount: 16,
			activeVersion: "v1.0",
			durationDays: 30,
		};
		await page.route(/^https:\/\//, (r) => r.abort());
		let role = "admin";
		const policy = (key: string, revision: number, state: string) => ({
			id: key,
			trackId,
			kind: "policy",
			title: `Policy ${revision}`,
			revision,
			state,
			changelog: "Synthetic draft",
			checksum: null,
		});
		const lessonId = crypto.randomUUID();
		const curriculum = {
			...policy(crypto.randomUUID(), 1, "published"),
			title: "First track",
			kind: "curriculum",
		};
		const cohort = {
			id,
			name: "Winter cohort",
			start: "2026-12-01",
			end: "2026-12-30",
			revision: 1,
			programId: id,
			capacity: 30,
			timezone: "Africa/Lagos",
			state: "active",
		};
		const upgrade = crypto.randomUUID();
		const first = policy(id, 1, "published");
		const second = policy(trackId, 2, "draft");
		await page.route("**/api/v1/**", (r) => {
			const req = r.request();
			const path = new URL(req.url()).pathname;
			if (path.endsWith("/content/search"))
				return r.fulfill({
					json: {
						more: false,
						items: [
							{
								kind: "lesson",
								id: lessonId,
								title: "Existing lesson",
								program: id,
								context: "Engineering",
								track: trackId,
								version: curriculum.id,
								revision: 1,
							},
						],
					},
				});
			if (path.endsWith("/me"))
				return r.fulfill({
					json: {
						id,
						email: "actor@example.invalid",
						name: "Test",
						locale: "en",
						timezone: "Africa/Lagos",
						enabledMfa: true,
						verifiedMfa: true,
						requiresMfa: false,
						grants: [{ id, role, scope: id, label: "Test" }],
					},
				});
			if (path.endsWith("/cohorts"))
				return r.fulfill({ json: { items: [cohort], next: null } });
			if (path.endsWith(`/cohorts/${id}`))
				return r.fulfill({
					json: {
						...cohort,
						offerings: [
							{
								scope: id,
								trackId,
								name: "Engineering",
								capacity: 30,
								curriculumId: curriculum.id,
								curriculumVersion: 1,
								policyVersion: 1,
								policyId: id,
								mentors: [id],
							},
						],
						calendar: [{ day: 7, label: "Code workshop", workshop: true }],
						blockers: [],
					},
				});
			if (path.endsWith("/migrations/preview"))
				return r.fulfill({
					json: {
						learners: 9,
						attempts: 4,
						progress: 7,
						releases: 3,
						digest: "0".repeat(64),
						source: [{ id, title: "Intro to functions" }],
						target: [{ id: upgrade, title: "Functions and scope" }],
					},
				});
			if (path.endsWith("/versions"))
				return r.fulfill({
					json: {
						items:
							new URL(req.url()).searchParams.get("kind") === "policy"
								? [first, second]
								: new URL(req.url()).searchParams.get("trackId") === trackId
									? [curriculum]
									: [],
						next: null,
					},
				});
			if (path.endsWith(curriculum.id))
				return r.fulfill({
					json: {
						...curriculum,
						body: {
							kind: "curriculum",
							title: "First track",
							locale: "en",
							competencies: ["Testing"],
							courses: [
								{
									id: crypto.randomUUID(),
									title: "Web foundations",
									modules: [
										{
											id: crypto.randomUUID(),
											title: "Basics",
											lessons: [
												{
													id: lessonId,
													title: "Existing lesson",
													objectives: "Learn",
													instructions: "Read",
													practice: "Try",
													evidence: "Share",
													discussion: "",
													duration: 15,
													prerequisites: [],
													evaluatorNotes: "",
													resources: [
														{
															id: crypto.randomUUID(),
															title: "Reading",
															creator: "Staff",
															reviewed: "2026-12-20",
															duration: 10,
															section: "",
															required: true,
															text: "Synthetic lesson",
														},
													],
												},
											],
										},
									],
								},
							],
						},
					},
				});
			if (path.includes("/versions/")) {
				const header = path.includes(trackId) ? second : first;
				if (path.endsWith("/publish")) header.state = "published";
				if (path.endsWith("/retire")) header.state = "retired";
				return r.fulfill({
					json: {
						...header,
						body: {
							kind: "policy",
							title: header.title,
							weights: {
								daily: 15,
								assessments: 10,
								weekly: 25,
								capstone: 30,
								defence: 15,
								professionalism: 5,
							},
							teamPercent: 40,
							pass: 75,
							defenceMinimum: 60,
							minimumCompetency: 3,
							workshops: 3,
						},
					},
				});
			}
			if (path.endsWith("/transfer-preview"))
				return r.fulfill({
					json: {
						source: id,
						target: trackId,
						required: true,
						completed: [
							{ id, title: "Git basics", objectives: "Create a commit" },
						],
						lessons: [
							{
								id: trackId,
								title: "Version control",
								objectives: "Commit changes",
							},
						],
					},
				});
			if (path.endsWith("/export"))
				return r.fulfill({
					json: { csv: "Name,Verified email,Cohort,Track,Status" },
				});
			if (req.method() === "PATCH" && path.includes("/enrollments/")) {
				expect(req.postDataJSON().credit.matches).toEqual([
					{ from: id, to: trackId },
				]);
				return r.fulfill({ json: { id: trackId } });
			}
			if (path.endsWith("/staff"))
				return r.fulfill({
					json: {
						scopes: [
							{
								id,
								name: "Example cohort · Engineering",
								cohortId: id,
								canManage: role === "admin",
							},
							...(role === "admin"
								? [
										{
											id: trackId,
											name: "Destination",
											canManage: true,
											cohortId: id,
										},
									]
								: []),
						],
					},
				});
			if (path.endsWith("/dashboard")) {
				const date = new Date().toISOString();
				return r.fulfill({
					json: {
						asOf: date,
						active: 1,
						measured: 1,
						required: 2,
						completed: 1,
						present: 1,
						held: 1,
						pending: 0,
						oldest: null,
						support: 1,
						assessment: null,
						assessed: 0,
						activity: [0, 0, 0, 0, 0, 1, 0],
						localSupport: true,
						canManage: false,
						next: null,
						items: [
							{
								id,
								name: "Example learner",
								total: 2,
								completed: 1,
								overdue: 0,
								blockers: 1,
								present: 1,
								held: 1,
								pending: 0,
								oldest: null,
								paused: null,
								pauseRevision: 0,
								support: [
									{
										id,
										kind: "missed",
										evidence: date,
										state: "open",
										plan: "Review brief",
										revision: 1,
									},
								],
							},
						],
					},
				});
			}
			if (path.endsWith("/progress-evidence"))
				return r.fulfill({
					json: {
						work: [
							{
								id: "00000000-0000-4000-8000-000000000001",
								title: "Community brief",
								kind: "project",
								submitted: true,
							},
						],
						sessions: [
							{
								id: "00000000-0000-4000-8000-000000000002",
								title: "Design workshop",
								starts: "2026-06-12T09:00:00+00:00",
								status: "equivalent",
								credited: true,
							},
						],
						support: ["missed"],
					},
				});
			if (path.endsWith("/project-totals"))
				return r.fulfill({ json: { total: 2, reviewed: 1 } });
			if (
				path.endsWith("/enrollments") &&
				new URL(req.url()).searchParams.get("attention") === "delayed"
			)
				return r.fulfill({ json: { items: [], next: null } });
			if (path.endsWith("/enrollments") || path.endsWith(`/enrollments/${id}`))
				return r.fulfill({
					json: {
						items: [
							{
								id,
								scope: id,
								name: "Example learner",
								cohort: "Example cohort",
								track: "Engineering",
								state: "active",
								revision: 1,
								canManage: role === "admin",
								canTransfer: role === "admin",
								summary: { total: 2, completed: 1, overdue: 0, blockers: 1 },
							},
						],
						next: null,
					},
				});
			if (path.endsWith("/offerings"))
				return r.fulfill({
					json: {
						tracks: [
							{
								id: trackId,
								name: "Engineering",
								versions:
									role === "lead"
										? [{ id: upgrade, kind: "curriculum", version: 2 }]
										: [],
							},
						],
						mentors: [{ id, name: "Example mentor" }],
					},
				});
			const summer = {
				...program,
				id: "00000000-0000-4000-8000-000000000099",
				code: "SUMMER-ACADEMY",
				name: "Summer Academy",
				durationDays: 21,
				trackCount: 0,
			};
			if (path.endsWith("/programs") && req.method() === "POST") {
				expect(req.postDataJSON()).toMatchObject({
					code: summer.code,
					name: summer.name,
					durationDays: 21,
				});
				return r.fulfill({ json: summer });
			}
			if (path.endsWith(summer.id)) return r.fulfill({ json: summer });
			if (
				path.endsWith("/tracks") &&
				new URL(req.url()).searchParams.get("programId") === summer.id
			)
				return r.fulfill({ json: { items: [], canCreate: true, next: null } });
			if (req.method() === "POST")
				return r.fulfill({ status: 409, json: { code: "CONFLICT" } });
			if (path.endsWith(id)) return r.fulfill({ json: program });
			if (path.endsWith(trackId)) return r.fulfill({ json: track });
			return r.fulfill({
				json: {
					items: path.endsWith("programs")
						? [
								program,
								{
									...program,
									id: trackId,
									name: "Weekend Academy",
									code: "WEEKEND",
									durationDays: 21,
								},
							]
						: role === "admin"
							? [
									track,
									...["Product Design", "Graphic Design"].map((name, i) => ({
										...track,
										id: trackId.slice(0, -1) + (i + 2),
										name,
										code: i ? "GD" : "PD",
									})),
								]
							: [track],
					canCreate: true,
					next: null,
				},
			});
		});
		role = "lead";
		await page.goto("http://127.0.0.1:5202/admin/lead/programs");
		await expect(page.locator(".track-tile")).toBeVisible();
		await expect(page.getByRole("button", { name: "New program" })).toHaveCount(
			0,
		);
		await expect(
			page.getByText("30 days · 5 modules · 16 learners"),
		).toBeVisible();
		await page.getByRole("link", { name: "Manage curriculum" }).click();
		await expect(
			page.getByRole("button", { name: /Web foundations/ }),
		).toBeVisible();
		await checkLayout(page, "lead-content");
		await page.getByRole("button", { name: /Web foundations/ }).click();
		await expect(
			page.getByRole("dialog", { name: "Manage version" }),
		).toBeVisible();
		await checkLayout(page, "course-modal");
		await page.getByRole("button", { name: "Open version" }).click();
		await expect(
			page.getByRole("heading", { name: "Web foundations" }),
		).toBeVisible();
		await page.getByRole("button", { name: "Back to versions" }).click();
		await page.getByRole("button", { name: "New lesson", exact: true }).click();
		await checkLayout(page, "new-lesson-modal");
		await page.getByLabel("Lesson title").fill("Intro to testing");
		await page.getByLabel("Learning outcomes").fill("Write a review");
		await page.getByRole("button", { name: "Continue in editor" }).click();
		await expect(page.locator('input[value="Existing lesson"]')).toHaveCount(1);
		await expect(page.locator('input[value="Intro to testing"]')).toHaveCount(
			1,
		);
		role = "admin";
		await page.goto("http://127.0.0.1:5202/admin/admin/programs");
		await page
			.getByRole("button", { name: "New program", exact: true })
			.click();
		await expect(
			page.getByRole("dialog", { name: "New program" }),
		).toBeVisible();
		await expect(page.locator('input[name="duration"]')).toHaveValue("30");
		await page.locator('input[name="name"]').fill("Summer Academy");
		await expect(page.locator('input[name="code"]')).toHaveValue(
			"SUMMER-ACADEMY",
		);
		await page.locator('input[name="duration"]').fill("21");
		await page.getByRole("button", { name: "Create program" }).click();
		await expect(
			page.getByRole("heading", { name: "Summer Academy" }),
		).toBeVisible();
		await expect(page.getByText("No tracks yet")).toBeVisible();
		await expect(page.getByRole("button", { name: "New track" })).toBeEnabled();
		await page.locator(".program-bar h2 a").click();
		await expect(page.getByText("Weekend Academy")).toBeVisible();
		await page.locator(".cat-row").first().click();
		await expect(page.locator(".track-tile")).toHaveCount(3);
		await expect(
			page.getByRole("heading", { name: "DEXTA Academy", exact: true }),
		).toBeVisible();
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 850 });
			await page.emulateMedia({
				colorScheme: width === 390 || width === 1440 ? "dark" : "light",
			});
			await expect(page.locator(".cat-row").last()).toBeVisible();
			if (width === 390 || width === 1280)
				await page.screenshot({
					path: `../../docs/evidence/v15/program-admin-${width}.png`,
					fullPage: true,
				});
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(width);
		}
		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByRole("button", { name: "New track" }).click();
		await page.getByLabel("Code", { exact: true }).fill("ENG");
		await page.getByLabel("Name", { exact: true }).fill("Engineering");
		await page.getByRole("button", { name: "Save changes" }).click();
		await expect(page.getByText("This code is already in use.")).toBeVisible();
		await page.getByRole("button", { name: "Cancel" }).click();
		await page.locator(".cat-row").first().click();
		await expect(page.getByText("Testing")).toBeVisible();
		await page.reload();
		await expect(page.getByText("Testing")).toBeVisible();
		await page.getByRole("link", { name: "Manage curriculum" }).click();
		await expect(page.getByRole("button", { name: /^Track ·/ })).toContainText(
			"Engineering",
		);
		await page.goBack();
		await page.getByRole("button", { name: "Edit", exact: true }).click();
		await expect(page.getByLabel("Code", { exact: true })).not.toBeEditable();
		await page.goto("http://127.0.0.1:5202/admin/admin/cohorts#cohort=new");
		await page.getByRole("combobox", { name: "Program" }).selectOption(id);
		await page.getByLabel("Cohort name").fill("Example cohort");
		await checkLayout(page, "cohort-wizard");
		await page.getByLabel("Start date").fill("2026-12-21");
		await expect(page.getByLabel("End date")).toHaveValue("2027-01-19");
		await page.getByRole("combobox", { name: "Program" }).selectOption(trackId);
		await expect(page.getByLabel("End date")).toHaveValue("2027-01-10");
		await page.getByRole("combobox", { name: "Program" }).selectOption(id);
		await expect(page.getByLabel("End date")).toHaveValue("2027-01-19");
		await page.getByRole("button", { name: "Next", exact: true }).click();
		await page.getByLabel("Engineering").check();
		await checkLayout(page, "cohort-tracks");
		await page.getByLabel("Example mentor").check();
		await expect(page.getByLabel("Grading policy")).toBeDisabled();
		await page.getByRole("button", { name: "Next", exact: true }).click();
		await expect(page.getByText("2027-01-17", { exact: true })).toBeVisible();
		for (const width of [360, 390, 1280, 1440]) {
			await page.setViewportSize({ width, height: 850 });
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(width);
		}
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("http://127.0.0.1:5202/admin/admin/learners");
		await page.getByRole("button", { name: /^Cohort and track/ }).click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: /Engineering/ })
			.click();
		await page.getByRole("button", { name: "Filters", exact: true }).click();
		await checkLayout(page, "admin-roster");
		await page.setViewportSize({ width: 1280, height: 850 });
		await page.getByRole("button", { name: "Columns", exact: true }).click();
		const progress = page
			.getByRole("dialog")
			.getByLabel("Progress", { exact: true });
		await progress.uncheck();
		await expect(page.locator(".roster-wrap .roster-meter")).toBeHidden();
		await progress.check();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "Done", exact: true })
			.click();
		await Promise.all([
			page.waitForResponse(
				(r) => new URL(r.url()).searchParams.get("sort") === "-name",
			),
			page.getByRole("button", { name: "Sort Learner descending" }).click(),
		]);
		await page.getByLabel("Select page", { exact: true }).check();
		const [csvRequest] = await Promise.all([
			page.waitForRequest((r) => r.url().endsWith("/enrollments/export")),
			page.getByRole("button", { name: "Export selected" }).click(),
		]);
		expect(csvRequest.postDataJSON()).toMatchObject({ ids: [id], scope: id });
		await page.getByRole("button", { name: "Clear selection" }).click();
		const download = page.waitForEvent("download");
		await page.getByRole("button", { name: "Export CSV" }).click();
		expect((await download).suggestedFilename()).toBe("roster.csv");
		await expect(page.getByText("50%", { exact: true })).toBeVisible();
		const filteredRoster = (attention: string) =>
			page.waitForResponse((response) => {
				const url = new URL(response.url());
				return (
					url.pathname === "/api/v1/enrollments" &&
					url.searchParams.get("attention") === attention &&
					response.ok()
				);
			});
		const delayed = filteredRoster("delayed");
		await page.getByRole("button", { name: /Overdue lessons/ }).click();
		await delayed;
		await expect(
			page.getByText("Example learner", { exact: true }),
		).toHaveCount(0);
		await Promise.all([
			filteredRoster("blocked"),
			page.getByRole("button", { name: "With blockers", exact: true }).click(),
		]);
		for (const width of [360, 1280]) {
			await page.setViewportSize({ width, height: 844 });
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(width);
			await page.screenshot({
				path: `../../docs/evidence/v15/admin-roster-${width}.png`,
				animations: "disabled",
				fullPage: true,
			});
		}
		await page.getByText("Example learner", { exact: true }).click();
		await page.getByRole("button", { name: "Transfer" }).click();
		await page.getByLabel("Destination track").selectOption(trackId);
		await page
			.getByLabel("Equivalent destination lesson")
			.selectOption(trackId);
		await page.getByLabel(/I have reviewed/).check();
		await page.getByLabel("Reason for this change").fill("Same objectives");
		await page.getByRole("button", { name: "Confirm change" }).click();
		await expect(page.getByText("Enrollment updated")).toBeVisible();
		await page.goto("http://127.0.0.1:5202/admin/admin/cohorts");
		await page.getByRole("link", { name: /Winter cohort/ }).click();
		await page.getByRole("button", { name: "Calendar", exact: true }).click();
		await expect(page.getByText("2026-12-07", { exact: true })).toBeVisible();
		await checkLayout(page, "cohort-preview");
		await page.getByRole("button", { name: "Complete", exact: true }).click();
		await expect(page.getByRole("dialog").getByRole("textbox")).toBeVisible();
		await page.keyboard.press("Escape");
		await page.getByRole("button", { name: "Track offerings" }).click();
		await expect(
			page.getByRole("button", { name: "Change curriculum version" }),
		).toHaveCount(0);
		role = "lead";
		await page.goto(`http://127.0.0.1:5202/admin/lead/cohorts#cohort=${id}`);
		await page.getByRole("button", { name: "Track offerings" }).click();
		await page
			.getByRole("button", { name: "Change curriculum version" })
			.click();
		await page.getByLabel("New version").selectOption(upgrade);
		await page.getByRole("button", { name: "Preview impact" }).click();
		await expect(page.getByText("Kept in history only · 1")).toBeVisible();
		await page.getByLabel("Intro to functions").selectOption(upgrade);
		await expect(
			page.getByText("New lessons without credit · 0"),
		).toBeVisible();
		await expect(page.getByText(/4 assessment attempts/)).toBeVisible();
		await checkLayout(page, "migration");
		await page.keyboard.press("Escape");
		role = "mentor";
		await page.setViewportSize({ width: 360, height: 800 });
		await page.goto("http://127.0.0.1:5202/admin/mentor/learners");
		await page.getByRole("button", { name: "Filters", exact: true }).click();
		await Promise.all([
			filteredRoster("blocked"),
			page.getByRole("button", { name: "With blockers", exact: true }).click(),
		]);
		await expect(page.getByText("50%", { exact: true })).toBeVisible();
		await expect(
			page.getByRole("checkbox", { name: "Select page" }),
		).toHaveCount(0);
		await page.getByRole("button", { name: /Filters/ }).click();
		for (const width of [1440, 1024, 768, 390, 360]) {
			await page.setViewportSize({ width, height: 900 });
			await page
				.getByRole("button", { name: "Actions for Example learner" })
				.click();
			const actions = page.getByRole(width < 768 ? "dialog" : "menu");
			await expect(actions.getByText("Support plan")).toBeVisible();
			await expect(actions.getByText("Review competencies")).toBeVisible();
			await page.screenshot({
				path: `../../docs/evidence/v15/mentor-menu-${width}.png`,
				animations: "disabled",
			});
			await page.keyboard.press("Escape");
			await expect(actions).toBeHidden();
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(width);
			await page.screenshot({
				path: `../../docs/evidence/v15/mentor-roster-${width}.png`,
				animations: "disabled",
				fullPage: true,
			});
		}
		await page.getByText("Example learner", { exact: true }).click();
		await expect(
			page.getByText("Reported blockers", { exact: true }),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(
			0,
		);
		await expect(page.getByRole("button", { name: "Suspend" })).toHaveCount(0);
		await checkLayout(page, "mentor-profile");
		await page
			.getByRole("link", { name: /My learners/i })
			.last()
			.click();
		await page
			.getByRole("button", { name: "Actions for Example learner" })
			.click();
		await page.getByRole("button", { name: "View learner profile" }).click();
		await page.getByRole("link", { name: "View progress" }).click();
		await expect(page.getByText(/Approved equivalent/)).toBeVisible();
		await expect(page.getByText("Missed deliverables")).toBeVisible();
		await expect(
			page.getByRole("link", { name: /Competency history/ }),
		).toHaveAttribute("href", /competencies#learner=/);
		await checkLayout(page, "mentor-evidence");
		const request = page.waitForRequest((req) =>
			req.url().includes("/dashboard?"),
		);
		await page.getByRole("button", { name: "Support plan" }).click();
		expect(
			new URL((await request).url()).searchParams.get("enrollment"),
		).toEqual(id);
		const support = page.getByRole("dialog");
		await support.getByText("Missed assignments", { exact: true }).click();
		await expect(support.getByLabel("Follow-up plan")).toHaveValue(
			"Review brief",
		);
		await expect(support.getByText("Pause support checks")).toHaveCount(0);
		await page.keyboard.press("Escape");
		await expect(support).toBeHidden();
		await expect(
			page.getByRole("heading", { name: "Example learner" }),
		).toBeVisible();
		await expect(
			page.getByText(/Reported blockers · 1 · Overdue · 0/),
		).toBeVisible();
		await page
			.getByRole("link", { name: /My learners/i })
			.last()
			.click();
		await expect(page.locator(".roster-person")).toBeVisible();
		for (role of ["mentor", "lead", "admin"]) {
			await page.setViewportSize({ width: 1280, height: 844 });
			await page.goto(`http://127.0.0.1:5202/admin/${role}/learners`);
			await page
				.getByRole("button", { name: "Actions for Example learner" })
				.click();
			await page.getByRole("menuitem", { name: "View progress" }).click();
			await expect(page.getByText("Community brief")).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Academic evidence" }),
			).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Learning record" }),
			).toBeVisible();
			await expect(page.locator(".profile-metrics section")).toHaveCount(4);
			await expect(page.locator(".profile-metrics")).toContainText("1/2");
			if (role !== "mentor") await checkLayout(page, `${role}-profile`);
		}
		role = "admin";
		await page.goto("http://127.0.0.1:5202/admin/admin/content");
		await page.locator("header.workspace-header .search").click();
		await page
			.getByRole("combobox", { name: "Search workspace" })
			.fill("Existing lesson");
		await page.getByRole("option", { name: /Existing lesson/ }).click();
		await expect(page.locator(`#edit-${lessonId}`)).toBeFocused();
		await page.reload();
		await expect(page.locator(`#edit-${lessonId}`)).toBeVisible();
		await page.goto("http://127.0.0.1:5202/admin/admin/content");
		await expect(
			page.getByRole("button", { name: /^Program ·/ }),
		).toContainText("DEXTA Academy");
		const tracks = page.getByRole("button", { name: /^Track ·/ });
		await expect(tracks).toContainText("Engineering");
		await expect(
			page.getByRole("button", { name: /Web foundations/ }),
		).toBeVisible();
		await checkLayout(page, "admin-content");
		await tracks.click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: /Product Design/ })
			.click();
		await expect(page.getByText("No versions yet")).toBeVisible();
		await tracks.click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: /Engineering/ })
			.click();
		await expect(
			page.getByRole("button", { name: /Web foundations/ }),
		).toBeVisible();
		await page
			.locator("summary")
			.filter({ hasText: /Version history/ })
			.click();
		await page.getByRole("button", { name: "Grading policy" }).click();
		await page.getByText("Policy 2", { exact: true }).click();
		for (const action of ["Publish", "Archive published version"]) {
			await page.getByRole("button", { name: action, exact: true }).click();
			const dialog = page.getByRole("dialog");
			await dialog.getByRole("textbox").fill("Synthetic changelog");
			await dialog.getByRole("button", { name: "Confirm" }).click();
			await expect(dialog).toHaveCount(0);
			if (action === "Publish") {
				await page.getByLabel("Compare versions").selectOption(id);
				await expect(
					page.getByRole("heading", { name: "Policy 1" }),
				).toBeVisible();
				for (const width of [360, 768, 1280, 1920]) {
					await page.setViewportSize({ width, height: 844 });
					expect(
						await page.evaluate(() => document.documentElement.scrollWidth),
					).toBeLessThanOrEqual(width);
				}
			}
		}
		await page.getByRole("button", { name: "Back to versions" }).click();
		await page.getByRole("button", { name: "Curriculum", exact: true }).click();
		await page.setViewportSize({ width: 360, height: 800 });
		await expect(
			page.getByRole("button", { name: /Web foundations/ }),
		).toBeVisible();
		if (!(await page.getByRole("button", { name: "New draft" }).isVisible()))
			await page
				.locator("summary")
				.filter({ hasText: /Version history/ })
				.click();
		await page.getByRole("button", { name: "New draft" }).click();
		await page.getByLabel("Private evaluator notes").fill("Private test notes");
		await page
			.getByLabel("Instructions", { exact: true })
			.fill("Public test lesson");
		await page.getByRole("button", { name: "Duplicate course" }).click();
		await expect(page.getByLabel("Private evaluator notes")).toHaveCount(2);
		await checkLayout(page, "content-editor");
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(360);
		await page.getByRole("button", { name: "Learner preview" }).click();
		await expect(page.getByText("Public test lesson")).toHaveCount(2);
		await expect(page.getByText("Private test notes")).toHaveCount(0);
	} finally {
		await server.close();
	}
});
