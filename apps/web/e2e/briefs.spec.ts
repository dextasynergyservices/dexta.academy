import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

for (const role of ["lead", "admin"])
	test(`${role} authors and publishes a brief without setting cohort dates`, async ({
		page,
	}) => {
		const server = await preview({
			configFile: false,
			preview: { host: "127.0.0.1", port: 5202, strictPort: true },
		});
		try {
			const id = crypto.randomUUID(),
				track = crypto.randomUUID(),
				rubric = crypto.randomUUID();
			let saved: Record<string, unknown> | undefined;
			await page.route(/^https:\/\//, (r) => r.abort());
			await page.route("**/api/v1/**", (r) => {
				const req = r.request(),
					path = new URL(req.url()).pathname;
				if (path.endsWith("/me"))
					return r.fulfill({
						json: {
							id,
							email: "lead@example.invalid",
							name: "Synthetic Lead",
							locale: "en",
							timezone: "Africa/Lagos",
							enabledMfa: true,
							verifiedMfa: true,
							requiresMfa: false,
							grants: [{ id, role, scope: id, label: "Synthetic" }],
						},
					});
				if (path.endsWith("/projects") && req.method() === "GET")
					return r.fulfill({
						json: {
							items: saved ? [saved] : [],
							next: null,
							tracks: [{ id: track, title: "Engineering" }],
							rubrics: [
								{ id: rubric, track, title: "Delivery", cohort: "Test cohort" },
							],
						},
					});
				if (path.endsWith("/projects")) {
					const data = req.postDataJSON();
					saved = {
						id: data.id,
						definition: data.id,
						revision: 1,
						version: 1,
						state: "draft",
						body: data.body,
					};
					return r.fulfill({ json: saved });
				}
				if (path.endsWith("/targets"))
					return r.fulfill({
						json: [
							{
								id,
								name: "Alex",
								scope: id,
								cohort: "Cohort 01",
								track: "Engineering",
								mentors: [{ id: track, name: "Mentor" }],
							},
						],
					});
				if (path.endsWith("/assignments")) {
					expect(req.postDataJSON()).toMatchObject({
						program: id,
						mentor: track,
						enrollment: id,
						due: "2030-01-02T10:00:00.000Z",
					});
					return r.fulfill({ json: { id } });
				}
				if (path.endsWith("/discard")) {
					expect(req.postDataJSON()).toMatchObject({
						revision: 1,
						reason: "Duplicate draft",
					});
					return r.fulfill({ json: { id } });
				}
				if (path.endsWith("/state")) {
					saved = { ...saved, state: "published", revision: 2 };
					return r.fulfill({ json: saved });
				}
				return r.fulfill({ status: 404, json: {} });
			});
			if (role === "admin") await page.emulateMedia({ colorScheme: "dark" });
			await page.goto(
				`http://127.0.0.1:5202/admin/${role}/content#program=${id}`,
			);
			await page.getByRole("link", { name: "Project briefs" }).click();
			await expect(page).toHaveURL(new RegExp(`#briefs=${id}$`));
			await page.getByRole("button", { name: "New draft" }).click();
			const field = (name: string) => page.locator(`[name="${name}"]`);
			for (const [key, value] of Object.entries({
				title: "Community events",
				scenario: "Build a local events hub",
				objectives: "Help neighbours meet",
				criteria: "Visitors can register",
				"0instructions": "Build an accessible app",
				"0due": "Before release closes",
			}))
				await field(key).fill(value);
			await field("tracks").check();
			await field("rubric").selectOption(rubric);
			await field("ai").selectOption("guided");
			await field("0type").selectOption("repository");
			await page.evaluate(() => window.scrollTo(0, 0));
			await checkLayout(page, `${role}-brief`);
			await page.getByRole("button", { name: "Save draft" }).click();
			await page.getByRole("button", { name: "Publish" }).click();
			await page.getByRole("button", { name: "Confirm" }).click();
			await expect(page.locator(".brief-line")).toContainText("Published");
			await page.reload();
			await page.locator(".brief-line").click();
			await expect(field("title")).toBeDisabled();
			await page.getByRole("button", { name: "Assign to learner" }).click();
			const dialog = page.getByRole("dialog");
			await dialog.getByLabel("Learner and cohort").selectOption(id);
			await dialog.getByLabel("Assigned mentor").selectOption(track);
			await field("opens").fill("2030-01-01T11:00");
			await field("due").fill("2030-01-02T11:00");
			await field("closes").fill("2030-01-03T11:00");
			await field("attempts").fill("2");
			await field("late").selectOption("allow");
			await dialog.getByRole("button", { name: "Review assignment" }).click();
			await dialog.getByRole("button", { name: "Confirm" }).click();
			await expect(page.getByText(/Project scheduled/)).toBeVisible();
			await page.getByRole("button", { name: "Edit as new version" }).click();
			await expect(field("title")).toBeEditable();
			await field("title").fill("Revised registration");
			await page.locator(".cat-back:visible").last().click();
			await page.getByRole("button", { name: "Keep editing" }).click();
			await expect(field("title")).toHaveValue("Revised registration");
			await page.getByRole("button", { name: "Save draft" }).click();
			await page.getByRole("button", { name: "Delete draft" }).click();
			await dialog.locator("textarea").fill("Duplicate draft");
			await dialog.getByRole("button", { name: "Confirm" }).click();
			await expect(page.getByText("Draft deleted")).toBeVisible();
		} finally {
			await server.close();
		}
	});
