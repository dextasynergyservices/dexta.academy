import { expect, test } from "@playwright/test";
import { checkLayout } from "./responsive.js";
import { startTestWeb } from "./server.js";

test.use({ baseURL: "http://127.0.0.1:5208", actionTimeout: 20000 });

test("local outcome and restricted panel flows", async ({ page }) => {
	const stop = await startTestWeb(5208, false);
	try {
		const id = crypto.randomUUID(),
			person = crypto.randomUUID();
		let role = "lead";
		let submitted: unknown;
		let panel: { review: unknown; revision: number; date: string } | undefined;
		const packet = {
			id: person,
			name: "Demo Learner",
			track: "Engineering",
			overall: 81.55,
			projects: [],
			defence: 75,
			skills: [{ skill: "Debugging", current: 3, baseline: null }],
		};
		const second = {
			...packet,
			id: crypto.randomUUID(),
			name: "Demo Designer",
			track: "Product Design",
		};
		let approved = false,
			assigned = false,
			revoked = false;
		let certificate: string | null = null;
		await page.route(/^https:\/\//, (r) => r.abort());
		await page.route("**/api/v1/**", (r) => {
			const path = new URL(r.request().url()).pathname.slice(8);
			const json = (value: unknown) => r.fulfill({ json: value });
			if (path === "me")
				return json({
					id,
					features: { graduation: true, talent: true, certificates: true },
					email: "actor@example.invalid",
					name: "Example Person",
					locale: "en",
					timezone: "Africa/Lagos",
					enabledMfa: true,
					verifiedMfa: true,
					requiresMfa: true,
					grants: [{ id, role, scope: id, label: "Cohort 01" }],
				});
			if (path === "academic-tracks")
				return json([
					{
						scope: id,
						version: id,
						title: "Engineering",
						author: true,
						grader: true,
						lead: role === "lead",
						lessons: [],
					},
				]);
			if (path.endsWith("competencies"))
				return json([
					{
						id: person,
						name: "Demo Learner",
						skills: [],
						history: [],
						sources: [],
						grade: null,
						policy: null,
						snapshots: [],
					},
				]);
			if (path === `graduation-decisions/${person}/reviews`) {
				submitted = r.request().postDataJSON();
				return json({ id });
			}
			if (path === `certificates/${person}`) {
				const input = r.request().postDataJSON();
				expect(input).toMatchObject({
					confirm: true,
					reason: "Local lifecycle",
					previous: certificate,
				});
				revoked = input.action === "revoke";
				if (!revoked) certificate = crypto.randomUUID();
				return json({ id: certificate });
			}
			if (path === `talent-cases/${person}/reviewers`)
				return json([{ id, name: "Panel member", assigned }]);
			if (path === `talent-cases/${person}/assign`) {
				expect(r.request().postDataJSON()).toEqual({
					decision: id,
					reviewer: id,
					confirm: true,
				});
				assigned = true;
				return json({ id });
			}
			if (path.startsWith("graduation-decisions/"))
				return json({
					details:
						role === "lead"
							? {
									scope: id,
									pass: 70,
									minimumCompetency: 3,
									defenceMinimum: 60,
									workshops: 3,
									credits: approved ? 3 : 2,
									reviewValid: true,
									canPublish: false,
									skills: [],
									sessions: [],
									assessments: [],
									work: [],
									decisions: approved
										? [
												{
													revision: 1,
													date: new Date().toISOString(),
													reason: "Approved fixture",
													score: 82,
												},
											]
										: [],
								}
							: undefined,
					evaluator: role === "evaluator",
					lead: role === "lead",
					daily: [{ id, title: "Workshop exercise" }],
					projects: [],
					capstone: null,
					marks: null,
					revision: 0,
					review: null,
					snapshot: "",
					grade:
						role === "lead"
							? {
									overall: null,
									assessments: 80,
									gates: approved ? [] : ["attendance"],
								}
							: null,
					decision: approved ? id : null,
					decisionRevision: 0,
					date: approved ? new Date().toISOString() : null,
					published: approved ? 82 : null,
					certificate,
					revoked,
				});
			if (path === `talent-cases/${person}/timeline`)
				return json({
					capturedAt: "2026-12-01T15:00:00.000Z",
					priorRevision: 0,
					entries: [
						{
							skill: "Debugging",
							level: 3,
							entry: false,
							week: 3,
							verifiedAt: "2026-11-28T14:00:00.000Z",
							title: "Practice debugging",
							feedback: "Published practice comment",
						},
					],
				});
			if (path === "talent-cases/comparison") return json([packet, second]);
			if (path === "talent-cases/page")
				return json({
					tracks: ["Engineering", "Product Design"],
					items: [
						{ ...packet, history: panel ? [panel] : [] },
						{ ...second, history: [] },
					],
					total: 2,
					pending: panel ? 0 : 1,
					shortlist: 0,
					next: null,
				});
			if (path === `talent-cases/${person}`) {
				const data = r.request().postDataJSON();
				expect(data.confirm).toBe(true);
				expect(data.revision).toBe(0);
				panel = {
					revision: 1,
					review: data.review,
					date: new Date().toISOString(),
				};
				return json([{ ...packet, history: [panel] }]);
			}
			return json([]);
		});
		for (role of ["lead", "evaluator"]) {
			await page.goto(
				"/admin/" +
					role +
					"/" +
					(role === "lead" ? "graduation" : "competencies"),
			);
			await page.getByText("Demo Learner").first().click();
			await expect(page.locator(".outcome")).toContainText("Workshop exercise");
			await expect(
				page.getByText("Approve and publish graduation"),
			).toHaveCount(0);
			await checkLayout(page, `${role}-outcomes`);
			if (role === "lead") {
				await expect(page.locator(".outcome-gates li")).toHaveCount(8);
				await expect(page.locator(".outcome-gates")).toContainText(
					"2 qualifying sessions",
				);
				await expect(page.getByText("Issue certificate")).toHaveCount(0);
				approved = true;
				await page.reload();
				await page.getByText("Demo Learner").first().click();
				let old: string | null = null;
				for (const title of [
					"Issue certificate",
					"Revoke certificate",
					"Reissue certificate",
				]) {
					const form = page.locator(".outcome form").filter({ hasText: title });
					await form.getByLabel("Reason").fill("Local lifecycle");
					await form.getByRole("checkbox").check();
					if (title === "Revoke certificate") old = certificate;
					await form.getByRole("button").click();
					await expect(form).toHaveCount(0);
				}
				expect(certificate).not.toEqual(old);
				const nomination = page
					.locator(".outcome form")
					.filter({ hasText: "Talent reviewer" });
				await nomination.getByRole("combobox").selectOption(id);
				await nomination.getByRole("checkbox").check();
				await nomination.getByRole("button").click();
				await expect(page.getByText("Assigned to Panel member")).toBeVisible();
				await checkLayout(page, "lead-approved");
				approved = false;
				certificate = null;
			}
			if (role === "evaluator") {
				await expect(page.getByRole("dialog")).toHaveCount(0);
				const form = page.locator(".outcome form");
				await form.locator(`select[name="${id}"]`).selectOption("3");
				await form.locator("select[name=professionalism]").selectOption("4");
				await form.locator("textarea").fill("Workshop exercise evidence");
				await form
					.getByRole("button", { name: "Submit for lead review" })
					.click();
				await expect(
					page.locator(".outcome").getByText("Saved", { exact: true }),
				).toBeVisible();
				expect(submitted).toEqual({
					revision: 0,
					marks: {
						daily: [{ activity: id, level: 3 }],
						professionalism: 4,
						evidence: "Workshop exercise evidence",
					},
				});
			}
		}
		role = "talent";
		await page.goto("/admin/talent/overview");
		await expect(page.locator(".overview-metrics")).toContainText(
			"Pending review",
		);
		await expect(page.locator(".talent-area form")).toHaveCount(0);
		await page.getByRole("link", { name: "All candidates" }).click();
		await page.locator(".case-choice input").first().check();
		await page.locator(".case-choice input").last().check();
		await page.getByRole("button", { name: "Compare evidence" }).click();
		const comparison = page.getByRole("dialog");
		await expect(comparison.getByText("Demo Designer")).toBeVisible();
		await expect(comparison.getByText("Demo Learner")).toBeVisible();
		await expect(comparison.locator("form,textarea")).toHaveCount(0);
		await checkLayout(page, "talent-compare");
		await page.keyboard.press("Escape");
		await page.locator(".talent-area .between select").selectOption("hold");
		await expect(page.locator(".talent-row")).toHaveCount(0);
		await page
			.locator(".talent-area .between select")
			.selectOption("pendingResult");
		await expect(page.locator(".talent-area form")).toHaveCount(0);
		await page.getByText("Demo Learner").first().click();
		await expect(page.getByLabel("Private rationale")).toBeVisible();
		await expect(page.getByText(/No comparable baseline/)).toBeVisible();
		await page.locator(".skill-timeline summary").click();
		await expect(page.getByText("Published practice comment")).toBeVisible();
		await expect(page.locator(".skill-timeline li")).toHaveCount(1);
		await expect(page.locator(".skill-timeline li")).toContainText("Week 3");
		await checkLayout(page, "panel-packet");
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await checkLayout(page, "panel-packet-dark");
		await expect(page).toHaveURL(
			new RegExp(`/admin/talent/evidence#${person}$`),
		);
		await page.reload();
		await expect(page.locator(".talent-ratings select")).toHaveCount(6);
		for (const field of await page.locator(".talent-ratings select").all())
			await field.selectOption("3");
		await page.locator("select[name=decision]").selectOption("hold");
		await page.getByLabel("Private rationale").fill("Synthetic review");
		const submit = page.getByRole("button", { name: "Record recommendation" });
		await submit.click();
		expect(panel).toBeUndefined();
		await page.locator(".outcome-confirm input").check();
		await submit.click();
		await expect(
			page.locator(".talent-area article:last-child details summary"),
		).toContainText("Hold");
		await page.goto(`/admin/talent/evidence#${crypto.randomUUID()}`);
		await expect(
			page.getByText("Only evidence assigned to you will appear here."),
		).toBeVisible();
		await expect(page.locator(".talent-area form")).toHaveCount(0);
	} finally {
		stop();
	}
});
