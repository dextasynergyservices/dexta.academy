import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

for (const theme of ["light", "dark"])
	test(
		theme +
			" pair three tracks, manage the roster, review a task and reopen as assigned mentor",
		async ({ page }) => {
			await page.addInitScript(
				(value) => localStorage.setItem("academy.theme", value),
				theme,
			);
			const layout = async (screen: string) => {
				expect(
					await page.evaluate(() =>
						document.documentElement.classList.contains("dark"),
					),
				).toBe(theme === "dark");
				if (screen === "mentor-team" || screen === "learner-team") {
					await expect(page.locator(".team-intro")).toHaveCSS(
						"position",
						"static",
					);
					await page.evaluate(() => window.scrollTo(0, 0));
				}
				await checkLayout(page, `${screen}-${theme}`);
			};
			const server = await preview({
				configFile: false,
				preview: { host: "127.0.0.1", port: 5210, strictPort: true },
			});
			try {
				const base = "http://127.0.0.1:5210",
					id = crypto.randomUUID(),
					title = "Community events",
					cohort = "Synthetic cohort";
				const learners = [
					"Engineering",
					"Product design",
					"Graphic design",
				].map((track, i) => ({
					id: crypto.randomUUID(),
					name: ["Alex Morgan", "Rita Ellis", "Lee North"][i],
					assigned: null,
					track,
				}));
				const mentor = { id, name: "Ayo Mentor" };
				const shared = {
					work: "Registration flow",
					link: "https://example.invalid/demo",
					disclosure: "No assistance",
				};
				let observation = "",
					verified = false;
				let submitted = false,
					graded = false;
				const summary = {
					defenceAt: null as string | null,
					defenceRevision: 0,
					id,
					name: "Team 04",
					cohort: id,
					cohortName: cohort,
					version: id,
					revision: 1,
					mentor,
					title,
					status: "open",
					opens: "2026-12-14T23:00:00.000Z",
					due: "2026-12-29T22:59:00.000Z",
					closes: "2026-12-30T23:00:00.000Z",
					members: learners.map((x) => ({
						enrollment: x.id,
						name: x.name,
						track: x.track,
						role: x.track,
						responsibility: "Registration",
						active: true,
					})),
				};
				let role = "lead",
					assigned = false,
					status = "done";
				await page.route(/^https:\/\//, (r) => r.abort());
				await page.route("**/api/v1/**", (r) => {
					const req = r.request(),
						path = new URL(req.url()).pathname.slice(8);
					const json = (v: unknown) => r.fulfill({ json: v });
					if (path === "me")
						return json({
							id,
							email: "teams@example.invalid",
							name: "Alex Morgan",
							locale: "en",
							timezone: "Africa/Lagos",
							enabledMfa: true,
							verifiedMfa: true,
							requiresMfa: false,
							grants: [{ id, role, scope: id, label: "Engineering" }],
						});
					if (path === "learning")
						return json({
							paths: [{ id, track: "Engineering", cohort, version: id }],
						});
					if (path === `learning/${id}`)
						return json({
							scope: id,
							revision: 1,
							enrollment: id,
							version: id,
							title: "Foundations",
							track: "Engineering",
							cohort,
							start: "2026-12-01",
							end: "2026-12-30",
							lessons: [],
							activities: [],
							progress: [],
							reflections: [],
							events: [],
							notices: [],
						});
					if (path === "teams/plan")
						return json({
							cohorts: [
								{
									id,
									name: cohort,
									program: id,
									start: "2026-12-01",
									end: "2026-12-30",
								},
							],
							versions: [{ id, title, program: id, tracks: [id], version: 1 }],
						});
					if (path === "teams/options")
						return json({ learners, mentors: [mentor] });
					if (path.endsWith("/submission")) {
						if (req.method() === "POST") {
							expect(req.postDataJSON().action).toBe("deliver");
							submitted = true;
							return json({ id });
						}
						return json({
							members: summary.members,
							me: role === "learner" ? learners[0].id : null,
							private: null,
							submitted: submitted ? summary.due : null,
							canWrite: true,
							proposals: [
								{
									id,
									lead: learners[0].id,
									confirmed: learners.map((l) => l.id),
									exceptions: [],
									evidence: shared,
								},
							],
						});
					}
					if (path === `teams/${id}/defence`) {
						expect(req.method()).toBe("PATCH");
						const body = req.postDataJSON();
						expect(body.revision).toBe(summary.defenceRevision);
						expect(body.reason).toBe("Demo session");
						summary.defenceAt = body.starts;
						summary.defenceRevision++;
						return json({ id });
					}
					if (path === "defence-sessions")
						return json(
							summary.defenceAt
								? [
										{
											team: id,
											name: summary.name,
											project: title,
											cohort,
											scopes: [id],
											starts: summary.defenceAt,
										},
									]
								: [],
						);
					if (path === "defences")
						return json([
							{
								id,
								title,
								teamId: id,
								scope: id,
								team: summary.name,
								name: learners[0].name,
								shared,
								personal: { ...shared, defence: "Private explanation" },
								teamScore: graded ? 75 : null,
								individualScore: graded ? 100 : null,
								defenceScore: graded ? 50 : null,
								capstone: graded ? 90 : null,
								rubric: {
									title: "Delivery",
									criteria: [
										{
											id,
											title: "Clarity",
											weight: 100,
											anchors: [
												"None",
												"Initial",
												"Partial",
												"Clear",
												"Complete",
											],
										},
									],
								},
							},
						]);
					if (path === `defences/${id}`) {
						expect(req.postDataJSON()).toMatchObject({
							team: [3],
							individual: [4],
							defence: [2],
						});
						graded = true;
						return json({ id });
					}
					if (path === "teams" && req.method() === "POST") {
						expect(req.postDataJSON().members).toHaveLength(3);
						assigned = true;
						return json({ id });
					}
					if (
						path === "teams" ||
						path === "teams/assigned" ||
						path.endsWith("/teams")
					)
						return json(assigned ? [summary] : []);
					if (path === `tasks/${id}`) {
						status = req.postDataJSON().status;
						return json({ id });
					}
					if (path.endsWith("/observations/decision")) {
						verified = req.postDataJSON().decision === "verified";
						return json({ id });
					}
					if (path.endsWith("/observations")) {
						if (req.method() === "POST") {
							observation = req.postDataJSON().body;
							return json({ id });
						}
						return json([
							{
								id,
								subject: learners[1].id,
								body: observation,
								decision: verified ? "verified" : null,
							},
						]);
					}
					if (path === `teams/${id}`)
						return json({
							...summary,
							viewer: role,
							peerTargets: role === "learner" ? [learners[1].id] : undefined,
							scenario: "Make events accessible",
							objectives: "Plan",
							criteria: "Invite",
							milestones: [{ id, title: "Validate" }],
							events: [],
							tasks: [
								{
									id,
									title: "Review flow",
									owner: learners[0].id,
									ownerName: "Alex Morgan",
									due: summary.due,
									revision: 1,
									status,
									milestone: id,
									resource: "",
									blocker: "",
								},
							],
						});
					return json([]);
				});
				await page.goto(`${base}/admin/lead/teams`);
				await page.getByRole("button", { name: "Assign team" }).click();
				const d = page.getByRole("dialog");
				await d.getByLabel("Team name").fill(summary.name);
				await d.getByLabel("Cohort").selectOption(id);
				await d.getByLabel("Project brief").selectOption(id);
				await d.getByLabel("Mentor").selectOption(id);
				for (const x of learners) await d.getByLabel(x.name).check();
				for (const field of await d.getByLabel("Responsibility").all())
					await field.fill("Registration");
				await d.getByLabel("Reason for assignment").fill("Cross-track pairing");
				await layout("lead-team-pair");
				await d.getByRole("button", { name: "Save team assignment" }).click();
				await expect(page.getByText("Changes saved")).toBeVisible();
				await page.getByRole("button", { name: "Schedule defence" }).click();
				await d.getByLabel("Date and time (WAT)").fill("2099-12-20T11:30");
				await d
					.getByLabel("Reason for this schedule change")
					.fill("Demo session");
				await layout("lead-defence-schedule");
				await d.getByRole("button", { name: "Save schedule" }).click();
				await expect(
					page.getByRole("button", { name: "Reschedule defence" }),
				).toBeVisible();
				expect(summary.defenceAt).toBe("2099-12-20T10:30:00.000Z");
				role = "admin";
				await page.goto(`${base}/admin/admin/teams`);
				await page.getByRole("button", { name: "Reschedule defence" }).click();
				await d.getByLabel("Date and time (WAT)").fill("2099-12-20T12:30");
				await d
					.getByLabel("Reason for this schedule change")
					.fill("Demo session");
				await d.getByRole("button", { name: "Save schedule" }).click();
				await expect(
					page.locator("time[datetime='2099-12-20T11:30:00.000Z']"),
				).toBeVisible();
				await page.getByRole("button", { name: "Manage team" }).click();
				await d.getByLabel("Alex Morgan").uncheck();
				await expect(d.getByLabel("Explain why")).toBeVisible();
				await layout("admin-team-edit");
				role = "learner";
				await page.goto(`${base}/app/home#team`);
				await expect(page.getByText("Review flow")).toBeVisible();
				const search = page.getByRole("searchbox", {
					name: "Find a task or owner",
				});
				await search.fill("no match");
				await expect(page.getByText("Review flow")).toHaveCount(0);
				await search.fill("morgan");
				await expect(page.getByText("Review flow")).toBeVisible();
				const statusFilter = page.getByRole("combobox", {
					name: "Status",
					exact: true,
				});
				await statusFilter.selectOption("blocked");
				await expect(page.getByText("Review flow")).toHaveCount(0);
				await statusFilter.selectOption("");
				await page.getByLabel("Sort tasks").selectOption("owner");
				await page.getByRole("button", { name: "Descending order" }).click();
				await expect(
					page.locator('table[aria-label="Tasks"] th[aria-sort="descending"]'),
				).toHaveText("Owner");
				await search.clear();
				await page.goto(`${base}/app/teams`);
				await page.reload();
				await expect(page.getByText("Review flow")).toBeVisible();
				await expect(page.getByRole("button", { name: "Reopen" })).toHaveCount(
					0,
				);
				await layout("learner-team");
				await page.getByText("Confidential peer feedback").click();
				await page
					.getByRole("combobox", { name: /Teammate/ })
					.selectOption(learners[1].id);
				await page
					.getByLabel("What did you observe?")
					.fill("Checked the design flow");
				await page.getByRole("button", { name: "Send privately" }).click();
				await expect(
					page.getByText("Feedback sent to your mentor."),
				).toBeVisible();
				await expect(page.getByText("Checked the design flow")).toHaveCount(0);
				await page.getByRole("button", { name: "Submit shared work" }).click();
				await expect(
					page.getByRole("button", { name: "Submit private evidence" }),
				).toBeVisible();
				await layout("private-contribution");
				await page.getByRole("button", { name: "Add task" }).click();
				await expect(d.getByLabel("Task name")).toBeVisible();
				await page.keyboard.press("Escape");
				role = "mentor";
				await page.goto(`${base}/admin/mentor/teams`);
				await expect(page.getByText("Review flow")).toBeVisible();
				await page
					.locator("summary")
					.filter({ hasText: "Review observations" })
					.click();
				await expect(page.getByText("Checked the design flow")).toBeVisible();
				await page
					.getByRole("combobox", { name: /Review observations/ })
					.selectOption("verified");
				await page
					.getByLabel("Reason for decision")
					.fill("Confirmed with the design");
				await layout("mentor-team");
				await page.getByRole("button", { name: "Record decision" }).click();
				await expect(page.getByText("Verified", { exact: true })).toBeVisible();
				await page.getByRole("button", { name: "Reopen" }).click();
				await d.getByLabel("Reason").fill("Review with design");
				await d.getByRole("button", { name: "Update task" }).click();
				await expect(page.getByText("Changes saved")).toBeVisible();
				expect(status).toBe("doing");
				role = "evaluator";
				await page.goto(`${base}/admin/evaluator/defence`);
				await expect(
					page.getByRole("heading", { name: "Scheduled sessions" }),
				).toBeVisible();
				await expect(
					page.getByRole("button", { name: "Reschedule defence" }),
				).toHaveCount(0);
				await page.getByRole("button", { name: "View submissions" }).click();
				await layout("evaluator-sessions");
				await page
					.getByRole("button", { name: "Evaluate", exact: true })
					.click();
				await expect(
					d.getByText("Private explanation", { exact: false }),
				).toBeVisible();
				await layout("evaluator-defence");
				for (const [index, level] of ["3", "4", "2"].entries())
					await d.locator("select").nth(index).selectOption(level);
				await d
					.getByLabel("Evidence and rationale")
					.fill("Walkthrough verified");
				await d.getByRole("checkbox").check();
				await d.getByRole("button", { name: "Record evaluation" }).click();
				await expect(page.getByText("90", { exact: true })).toBeVisible();
				await page
					.getByRole("button", { name: "View defence evidence" })
					.click();
				await expect(d.getByText(/Private explanation/)).toBeVisible();
				await expect(d.locator("select")).toHaveCount(0);
			} finally {
				await server.close();
			}
		},
	);
