import { expect, test } from "@playwright/test";
import { preview } from "vite";

test.use({ actionTimeout: 20000 });

test("assessment responses, pending receipt and scoped review fit the workspace", async ({
	page,
}) => {
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5209, strictPort: true },
	});
	try {
		const id = crypto.randomUUID(),
			q = crypto.randomUUID();
		let populated = false;
		let project = false,
			starts = 0;
		const reflection = crypto.randomUUID();
		let role = "learner",
			submitted = false;
		const track = "Engineering",
			cohort = "Cohort 01",
			title = "Week 3 knowledge check";
		const now = new Date().toISOString(),
			end = new Date(Date.now() + 3600000).toISOString();
		const questions = [
			{
				id: q,
				type: "single",
				skill: "Debugging",
				points: 5,
				prompt: "Which action improves debugging?",
				choices: [
					"Ignoring errors",
					"Reproducing and isolating the error",
					"Removing tests",
				],
			},
		];
		const row = {
			id,
			name: "Sample Learner",
			title,
			submitted: now,
			assignee: id,
			reviewed: false,
			revision: 1,
		};
		await page.route(/^https:\/\//, (r) => r.abort());
		await page.route("**/api/v1/**", (r) => {
			const path = new URL(r.request().url()).pathname.slice(8);
			const json = (v: unknown) => r.fulfill({ json: v });
			if (path === "me")
				return json({
					id,
					email: "test@example.invalid",
					name: "Alex Morgan",
					locale: "en",
					timezone: "Africa/Lagos",
					enabledMfa: true,
					verifiedMfa: true,
					requiresMfa: role !== "learner",
					grants: [{ id, scope: id, role, label: track }],
				});
			if (path === "learning")
				return json({ paths: [{ id: id, track, cohort, version: id }] });
			if (path === `learning/${id}`)
				return json({
					scope: id,
					revision: 1,
					enrollment: id,
					version: id,
					title: "Foundations",
					track,
					cohort,
					start: "2026-12-21",
					end: "2027-01-19",
					lessons: populated
						? [id, q].map((key, index) => ({
								id: key,
								title: index ? "Design review" : "Debugging",
								course: "Engineering",
								module: "Foundations",
								courseId: id,
								moduleId: q,
								duration: 30,
								locked: false,
								complete: !index,
								objectives: "Trace a function",
								instructions: "Read the example",
								practice: "Trace the input",
								evidence: "Share notes",
								discussion: "",
								prerequisites: [],
								resources: [],
							}))
						: [],
					activities: populated
						? [id, q].map((key) => ({
								id: key,
								lesson: key,
								title: "Foundations",
								scope: id,
								version: id,
								revision: 1,
								status: "open",
								overridden: false,
								reason: null,
								opens: now,
								due: end,
								closes: end,
								required: true,
								attempts: 1,
								minutes: null,
								upcoming: true,
								late: "allow",
								ai: "guided",
								visibility: "on-review",
							}))
						: [],
					progress: [],
					reflections: [],
					events: [],
					notices: [],
				});
			const profile = {
				id,
				name: row.name,
				skills: ["Debugging"],
				history: [],
				sources: [{ id, title, skills: ["Debugging"], baseline: true }],
				grade: null,
				policy: null,
				snapshots: [],
			};
			if (path.endsWith("/competencies")) return json([profile]);
			if (path.endsWith("/academic-profile"))
				return json(
					populated
						? {
								...profile,
								grade: {
									assessments: 75,
									overall: 81.55,
									gates: ["attendance"],
								},
								policy: {
									kind: "policy",
									title: "Synthetic grading policy",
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
								skills: ["Debugging", "Problem solving"],
								history: [
									{
										result: id,
										skill: "Debugging",
										level: 3,
										notes: "Verified",
										next: "Practise tracing",
										revision: 1,
										date: now,
										reviewer: "Example Mentor",
									},
								],
								snapshots: [{ id, date: now, assessments: 84 }],
							}
						: profile,
				);
			if (path === "staff")
				return json({
					scopes: [{ id, cohortId: id, name: track, canManage: true }],
				});
			if (path === "leaderboard/report")
				return json({
					enabled: true,
					choices: [{ id, title, week: 1 }],
					hidden: false,
					own: null,
					rows: [],
					count: 0,
					asOf: now,
				});
			if (path.endsWith("/leaderboard"))
				return json({
					scope: id,
					choices: [{ id, title, week: 1 }],
					revision: 1,
					enabled: true,
					included: [id],
				});
			if (path === "leaderboard")
				return json({
					enabled: true,
					hidden: false,
					choices: [{ id, title, week: 1 }],
					own: { rank: 1, alias: "A1", score: 98 },
					rows: [],
					count: 0,
					asOf: now,
				});
			if (path.startsWith("academic-tracks/")) return json([]);
			if (path.endsWith("/assessments"))
				return json([
					{
						id,
						title: project ? "Build a workshop booking form" : title,
						instructions: project
							? "Develop and test a responsive registration form."
							: "Answer all questions.",
						kind: project ? "practical" : "knowledge",
						lesson: null,
						ai: "guided",
						visibility: "on-review",
						minutes: 60,
						attempts: 1,
						opens: now,
						due: end,
						closes: end,
						reveal: "never",
						count: project ? 2 : 1,
						revision: 1,
						status: "open",
						manual: project,
						history: submitted
							? [
									{
										id,
										number: 1,
										submitted: now,
										deadline: end,
										score: null,
										feedback: null,
									},
								]
							: [],
					},
				]);
			if (path.endsWith("/attempts") || path.startsWith("attempts/")) {
				const body = r.request().postDataJSON();
				if (project && path.endsWith("/attempts")) starts++;
				if (path.endsWith("/submit")) submitted = true;
				return json({
					id,
					revision: (body.revision ?? 0) + 1,
					deadline: end,
					now,
					submitted: submitted ? now : null,
					questions: submitted
						? []
						: project
							? [
									{
										...questions[0],
										type: "coding",
										choices: [],
										prompt: "Share your work.",
									},
									{
										...questions[0],
										id: reflection,
										type: "long",
										choices: [],
										prompt: "Explain your decisions.",
									},
								]
							: questions,
					answers: body.answers ?? {},
					disclosure: body.disclosure ?? "",
				});
			}
			if (path === "academic-tracks")
				return json([
					{
						scope: id,
						version: id,
						title: track,
						author: role === "lead",
						grader: role === "evaluator" || role === "lead",
						lead: role === "lead",
						lessons: [],
					},
				]);
			if (path === "staff/review-oversight" || path === "reviews/queue") {
				const { q } = r.request().postDataJSON();
				if (
					q &&
					!`${row.name} ${title}`.toLowerCase().includes(q.toLowerCase())
				)
					return json({
						rows: [],
						total: 0,
						...(path === "reviews/queue" ? { staff: [] } : {}),
					});
			}
			if (path === "staff/review-oversight")
				return json({
					rows: [
						{
							id,
							name: row.name,
							title,
							submitted: now,
							reviewed: false,
							enrollment: id,
						},
					],
					total: 1,
				});
			if (path === "reviews/queue")
				return json({
					rows: [row],
					total: 1,
					assigned: 4,
					pending: 1,
					staff: [],
				});
			if (path.endsWith("/evidence"))
				return json({
					...row,
					questions,
					disclosure: "No AI",
					earned: 5,
					rubric: null,
					draft: null,
					recommendation: null,
					retest: false,
					answers: { [q]: "1" },
					previousAttempts: [
						{
							sequence: 1,
							submitted: now,
							score: 60,
							feedback: "Explain the failing case",
						},
					],
					history: [],
				});
			return json([]);
		});
		const check = async (label: string) => {
			for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
				await page.setViewportSize({ width, height: 850 });
				await expect
					.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
					.toBeLessThanOrEqual(width);
				if ([390, 1280].includes(width))
					await page.screenshot({
						path: `../../docs/evidence/v15/p4-local-${label}-${width}.png`,
						fullPage: true,
					});
			}
		};
		const base = "http://127.0.0.1:5209";
		await page.goto(`${base}/app/home#calendar`);
		await page.getByRole("button", { name: /Week 3 knowledge/ }).click();
		await expect(
			page.getByRole("button", { name: "Start assessment" }),
		).toBeVisible();
		expect(starts).toBe(0);
		await page.goto(`${base}/app/home#activities`);
		await page
			.getByRole("button", { name: "Assessments", exact: true })
			.click();
		await page.getByRole("button", { name: /Week 3 knowledge/ }).click();
		await page.getByRole("button", { name: "Start assessment" }).click();
		await page.getByLabel("Reproducing and isolating the error").check();
		await check("learner");
		await expect(page.getByText("Saved", { exact: true })).toBeVisible();
		await page.context().setOffline(true);
		await page.getByLabel(/Describe your AI/).fill("No AI");
		await expect(page.getByText(/Offline · reconnect to sync/)).toBeVisible();
		await page.context().setOffline(false);
		await expect(page.getByLabel(/Describe your AI/)).toHaveValue("No AI");
		await expect(page.getByText("Saved", { exact: true })).toBeVisible();
		await page.getByRole("button", { name: "Submit assessment" }).click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "Submit assessment" })
			.click();
		await expect(page.getByText("Awaiting publication")).toBeVisible();
		await page.getByRole("link", { name: "View competency profile" }).click();
		await expect(page.getByText("Not assessed", { exact: true })).toBeVisible();
		await page.evaluate(() => window.scrollTo(0, 0));
		await check("learner-profile-empty");
		populated = true;
		await page.reload();
		await expect(page.getByText("50%", { exact: true })).toBeVisible();
		await expect(page.getByText("84%", { exact: true })).toBeVisible();
		const grade = page.locator("article").filter({
			has: page.getByText("81.55", { exact: true }),
		});
		await expect(grade.getByRole("listitem")).toHaveText([
			"Workshop attendance",
		]);
		await page
			.getByRole("button", { name: "View details", exact: true })
			.click();
		await expect(page.getByText(/Practise tracing/)).toBeVisible();
		await page.getByRole("button", { name: "Hide details" }).click();
		await check("learner-profile");
		populated = false;
		await page.goto(`${base}/app/home#ranking`);
		await expect(page.getByText("#1", { exact: true })).toBeVisible();
		await check("ranking");
		project = true;
		submitted = false;
		await page.goto(`${base}/app/home`);
		await page
			.getByRole("button", { name: /Build a workshop booking form/ })
			.click();
		await expect(page).toHaveURL(/\/app\/projects#assignment=/);
		await expect(
			page.getByRole("heading", { name: "Projects & practice" }),
		).toBeVisible();
		const challenge = page.getByRole("button", { name: "Open challenge" });
		await expect(challenge).toBeVisible();
		await check("projects");
		await page.getByRole("button", { name: "Team", exact: true }).click();
		await expect(challenge).toHaveCount(0);
		await page.getByRole("button", { name: "Individual", exact: true }).click();
		await page.setViewportSize({ width: 390, height: 850 });
		await challenge.click();
		const evidence = page.getByRole("dialog", { name: "Project evidence" });
		await expect(evidence).toBeVisible();
		expect(starts).toBe(0);
		await evidence.getByRole("button", { name: "Start assessment" }).click();
		await evidence
			.getByLabel(/Evidence link/)
			.fill("https://example.invalid/demo");
		await evidence
			.getByLabel("Reflection", { exact: true })
			.fill("I verified keyboard navigation.");
		await evidence.getByLabel("AI usage disclosure").fill("No AI");
		await expect(evidence.getByText("Saved", { exact: true })).toBeVisible();
		await check("evidence");
		await evidence.getByRole("button", { name: "Submit evidence" }).click();
		await page
			.getByRole("dialog")
			.last()
			.getByRole("button", { name: "Submit evidence" })
			.click();
		await expect(page.getByText(/Awaiting manual review/)).toBeVisible();
		expect(starts).toBe(1);
		project = false;

		role = "admin";
		await page.goto(`${base}/admin/admin/reviews`);
		await page.getByRole("button", { name: "Filter", exact: true }).click();
		const adminSearch = page.getByRole("searchbox", {
			name: "Search by learner or assignment",
		});
		await adminSearch.fill("missing");
		await expect(page.getByText("No matching reviews.")).toBeVisible();
		await adminSearch.clear();
		await page
			.getByRole("combobox", { name: "Sort reviews" })
			.selectOption("oldest");
		await check("admin-queue");
		await page.getByRole("button", { name: /Sample Learner/ }).click();
		await expect(
			page.getByRole("heading", { name: "Sample Learner" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "View evidence" }),
		).toHaveCount(0);
		for (role of ["mentor", "evaluator", "lead"]) {
			await page.goto(`${base}/admin/${role}/reviews`);
			await page.getByRole("button", { name: "Pending", exact: true }).click();
			await expect(
				page.getByRole("button", { name: /Sample Learner/ }),
			).toBeVisible();
			if (role === "evaluator") {
				await expect(page.locator(".evaluation-summary strong")).toHaveText([
					"4",
					"1",
					"3",
				]);
				const search = page.getByRole("searchbox", {
					name: "Search by learner or assignment",
				});
				await search.fill("absentlearner");
				await expect(page.getByText("No matching reviews.")).toBeVisible();
				await expect(
					page.getByRole("button", { name: /Sample Learner/ }),
				).toHaveCount(0);
				await search.clear();
			}
			await check(`${role}-queue`);
			if (role === "lead") {
				await page.emulateMedia({
					colorScheme: "dark",
					reducedMotion: "reduce",
				});
				await check("lead-queue-dark");
				await page.emulateMedia({
					colorScheme: "light",
					reducedMotion: "no-preference",
				});
			}
			await page.getByRole("button", { name: /Sample Learner/ }).click();
			await expect(page.getByText("Explain the failing case")).toBeVisible();
			await expect(
				page.getByText("Reproducing and isolating the error"),
			).toBeVisible();
			await check(role);
			await page.getByRole("button", { name: "View evidence" }).click();
			await expect(page.getByRole("dialog")).toBeVisible();
			await page.keyboard.press("Escape");
			if (role === "lead") {
				const publish = page.getByRole("button", {
					name: "Publish",
					exact: true,
				});
				await expect(publish).toBeDisabled();
				await page
					.getByLabel("Feedback shared on publication")
					.fill("Clear reasoning.");
				await publish.click();
				await expect(
					page.getByRole("dialog", { name: "Publish this evaluation?" }),
				).toBeVisible();
				await page.keyboard.press("Escape");
				await expect(page.getByRole("dialog")).toHaveCount(0);
			}
			await page.goto(`${base}/admin/${role}/competencies`);
			await page.getByRole("button", { name: "Verify", exact: true }).click();
			await expect(page.getByRole("dialog")).toContainText("Sample Learner");
			await page.keyboard.press("Escape");
			await page.getByRole("button", { name: /Sample Learner/ }).click();
			await expect(page.getByRole("dialog")).toHaveCount(0);
			await page.getByRole("button", { name: "Verify competency" }).click();
			await expect(
				page
					.getByRole("dialog")
					.getByRole("button", { name: "Record verification" }),
			).toBeVisible();
			await check(`${role}-verify`);
		}
		role = "lead";
		await page.goto(`${base}/admin/lead/content`);
		await page
			.getByRole("button", { name: "Assessments", exact: true })
			.click();
		await page.getByRole("button", { name: "New assessment" }).click();
		const editor = page.locator("section.academic");
		await editor.getByLabel("Title", { exact: true }).fill("Entry diagnostic");
		await editor
			.getByLabel("Question", { exact: true })
			.fill("What is a function?");
		await editor.getByLabel("Competency", { exact: true }).fill("Reasoning");
		await editor
			.getByLabel(/Options, one per line/)
			.fill("A block of code\nA constant");
		await page.getByRole("button", { name: "Curriculum", exact: true }).click();
		await page
			.getByRole("button", { name: "Assessments", exact: true })
			.click();
		await expect(
			editor.getByRole("textbox", { name: "Question", exact: true }),
		).toHaveValue("What is a function?");
		await page.evaluate(() => window.scrollTo(0, 0));
		await check("lead");
		await editor.getByRole("button", { name: "Scoring keys" }).click();
		await editor.getByLabel("A block of code").check();
		await editor.getByRole("button", { name: "Preview" }).click();
		await expect(editor.getByLabel("A block of code")).not.toBeChecked();
		for (role of ["lead", "admin"]) {
			await page.goto(`${base}/admin/${role}/reports`);
			await expect(
				page.getByRole("heading", { name: "Leaderboard preview" }),
			).toBeVisible();
			await expect(page.getByText("Your ranking")).toHaveCount(0);
			await page.getByText("Leaderboard settings", { exact: true }).click();
			const enabled = page.getByLabel("Enable rankings for this track");
			await expect(enabled).toBeChecked();
			await page.getByLabel("Reason for the policy change").fill("Practice");
			const choice = page
				.locator(".board-settings input[type=checkbox]")
				.last();
			await choice.uncheck();
			await expect(
				page.getByText("Select at least one assessment to enable rankings."),
			).toBeVisible();
			await expect(
				page.getByRole("button", { name: "Save settings" }),
			).toBeDisabled();
			await choice.check();
			await expect(
				page.getByRole("button", { name: "Save settings" }),
			).toBeEnabled();
			await page.getByLabel("Published results").selectOption("week-1");
			await expect(
				page.getByText("Aliases only.", { exact: false }).last(),
			).toBeVisible();
			await check(`${role}-reports`);
		}
		for (role of ["talent", "admin"]) {
			await page.goto(`${base}/admin/${role}/overview`);
			await expect(page.getByRole("heading").first()).toBeVisible();
			await expect(page.getByText("Scoring keys")).toHaveCount(0);
			await expect(page.getByText("Sample Learner")).toHaveCount(0);
		}
	} finally {
		await new Promise<void>((resolve) =>
			server.httpServer.close(() => resolve()),
		);
	}
});
