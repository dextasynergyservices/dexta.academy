import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

test("individual evidence for each track and assigned mentor feedback", async ({
	page,
}) => {
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5208, strictPort: true },
	});
	try {
		const id = crypto.randomUUID(),
			base = "http://127.0.0.1:5208",
			now = new Date().toISOString(),
			end = new Date(Date.now() + 3600000).toISOString(),
			cohort = "Synthetic cohort";
		let role = "learner",
			track = "Engineering",
			type = "repository",
			saved: Record<string, unknown> = {},
			requested = false,
			recommended = false,
			published = false;
		const spec = () => ({
			type,
			instructions: "Include registration",
			required: true,
			owner: "individual",
			track: id,
			dueRule: "By the deadline",
		});
		await page.route(/^https:\/\//, (r) => r.abort());
		await page.route("https://files.example.invalid/*", (r) =>
			r.fulfill({
				contentType: "image/png",
				body: Buffer.from(
					"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
					"base64",
				),
			}),
		);
		await page.route("**/api/v1/**", (r) => {
			const path = new URL(r.request().url()).pathname.slice(8);
			const json = (v: unknown) => r.fulfill({ json: v });
			if (path === "me")
				return json({
					id,
					email: "synthetic@example.invalid",
					name: "Alex Morgan",
					locale: "en",
					timezone: "Africa/Lagos",
					enabledMfa: true,
					verifiedMfa: true,
					requiresMfa: role === "mentor",
					grants: [{ id, scope: id, role, label: track }],
				});
			if (path === "learning")
				return json({ paths: [{ id, track, cohort, version: id }] });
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
					lessons: [],
					activities: [],
					progress: [],
					reflections: [],
					events: [],
					notices: [],
				});
			if (path.endsWith("/projects"))
				return json([
					{
						id,
						brief: {
							title: "Community events",
							scenario: "Make events accessible",
							objectives: "Build a registration page",
							criteria: "Use clear labels",
							tracks: [id],
							milestones: ["Validate"],
							deliverables: [spec()],
							ai: "guided",
							rubric: id,
						},
						status: "open",
						version: 1,
						track: id,
						opens: now,
						due: end,
						closes: end,
						late: "allow",
						attempts: 2,
						history: [],
					},
				]);
			if (path.startsWith("submissions/") && path.endsWith("/file"))
				return json({
					url: `https://files.example.invalid/${path.split("/")[1]}`,
				});
			if (path === "files")
				return json({
					files: [
						{
							scope: id,
							id,
							state: "ready",
							bytes: 100,
							mime: "image/png",
							checksum: "test",
							attached: false,
						},
					],
				});
			if (path.endsWith("/assessments")) return json([]);
			if (path.endsWith("/submissions")) {
				saved = {
					...r.request().postDataJSON(),
					revision: 1,
					attempt: 1,
					submitted: null,
					feedback: null,
				};
				return json(saved);
			}
			if (path.endsWith("/submit")) {
				saved = { ...saved, revision: 2, submitted: now };
				return json(saved);
			}
			if (path === "academic-tracks")
				return json([
					{
						scope: id,
						version: id,
						title: track,
						author: false,
						grader: role === "lead",
						lead: role === "lead",
						lessons: [],
					},
				]);
			if (path === "reviews/queue")
				return json({ rows: [], total: 0, staff: [] });
			if (path.endsWith("/recommend")) {
				recommended = r.request().postDataJSON().levels[0] === 3;
				return json({ id });
			}
			if (path.endsWith("/publish")) {
				published = r.request().postDataJSON().revision === 1;
				return json({ id });
			}
			if (
				path.startsWith("project-reviews/") ||
				path.startsWith("project-publications/")
			)
				return json(
					requested || published
						? []
						: [
								{
									id,
									learner: "Alex Morgan",
									title: "Community events",
									due: end,
									evidence: { ...saved, attempt: 2 },
									previous: [{ ...saved, id: crypto.randomUUID() }],
									recommendation: recommended
										? {
												decision: "approved",
												feedback: "Clear work",
												score: 75,
												levels: [3],
												revision: 1,
											}
										: undefined,
									specs: [{ ...spec(), position: 1 }],
									rubric: {
										title: "Communication",
										criteria: [
											{
												title: "Clarity",
												id,
												weight: 100,
												anchors: ["None", "Some", "Fair", "Good", "Great"],
											},
										],
									},
								},
							],
				);
			if (path.endsWith("/changes")) {
				requested = true;
				return json({ id });
			}
			return r.fulfill({ status: 404, json: {} });
		});
		for (const [name, kind] of [
			["Engineering", "repository"],
			["Product Design", "design"],
			["Graphic Design", "image"],
		]) {
			track = name;
			type = kind;
			await page.emulateMedia({
				colorScheme: kind === "design" ? "dark" : "light",
			});
			await page.goto(`${base}/app/projects`);
			await page.getByRole("button", { name: "Open challenge" }).click();
			const dialog = page.getByRole("dialog");
			await dialog.getByLabel("Practice reflection").fill("I tested the flow");
			await dialog.getByLabel("AI usage disclosure").fill("No AI");
			if (kind === "repository") {
				await dialog
					.getByLabel("Repository and commit SHA")
					.fill("https://github.com/example/events");
				await dialog.getByText("Submit evidence").click();
				await expect(dialog.getByRole("alert").first()).toBeVisible();
				await expect(dialog.getByLabel("Practice reflection")).toHaveValue(
					"I tested the flow",
				);
				await dialog.getByLabel(/Full commit SHA/).fill("a".repeat(40));
			} else if (kind === "design")
				await dialog
					.getByLabel("Design link")
					.fill("https://figma.com/design/example");
			else await dialog.getByLabel("Image").selectOption(id);
			await checkLayout(page, `work-${kind}`);
			if (kind === "design") {
				await dialog.getByRole("button", { name: "Save draft" }).click();
				await expect(dialog.getByRole("status")).toHaveText("Draft saved");
			}
			await dialog.getByRole("button", { name: "Submit evidence" }).click();
			await dialog.getByRole("button", { name: "Confirm" }).click();
			await expect(
				dialog.getByText(/received and sent for review/),
			).toBeVisible();
		}
		role = "mentor";
		await page.goto(`${base}/admin/mentor/reviews`);
		await page.getByRole("button", { name: /Community events/ }).click();
		const dialog = page.getByRole("dialog");
		await dialog
			.getByLabel("Request changes")
			.fill("Check the visual hierarchy");
		await dialog.getByRole("button", { name: "Request changes" }).click();
		await dialog.getByRole("button", { name: "Confirm" }).click();
		await expect(page.getByText("Revision requested.")).toBeVisible();
		requested = false;
		await page.reload();
		await page.getByRole("button", { name: /Community events/ }).click();
		await dialog.getByText("Compare submissions").click();
		await expect(dialog.locator(".decision-grid article")).toHaveCount(2);
		for (const card of await dialog.locator(".decision-grid article").all()) {
			await card
				.getByRole("button", { name: "Load image" })
				.click({ timeout: 5000 });
			await expect(card.locator("img")).toBeVisible();
		}
		const sources = await dialog
			.locator(".decision-grid img")
			.evaluateAll((images) => images.map((img) => img.getAttribute("src")));
		expect(new Set(sources).size).toBe(2);
		await dialog.locator('select[name="level"]').selectOption("3");
		await dialog.locator('select[name="decision"]').selectOption("approved");
		await dialog.getByLabel("Feedback for learner").fill("Clear work");
		await checkLayout(page, "mentor-review");
		await dialog
			.getByRole("button", { name: "Send review to Program Lead" })
			.click();
		await dialog
			.getByRole("button", { name: "Confirm recommendation" })
			.click();
		await expect(page.getByText("Review recorded")).toBeVisible();
		expect(recommended).toBe(true);
		role = "lead";
		await page.goto(`${base}/admin/lead/reviews`);
		await page.getByRole("button", { name: /Community events/ }).click();
		await dialog
			.getByLabel("Reason for publication")
			.fill("Checked original work");
		await checkLayout(page, "lead-publication");
		await dialog
			.getByRole("button", { name: "Publish project decision" })
			.click();
		await dialog
			.getByRole("button", { name: "Confirm recommendation" })
			.click();
		await expect(page.getByText("Review recorded")).toBeVisible();
		expect(published).toBe(true);
	} finally {
		await server.close();
	}
});
