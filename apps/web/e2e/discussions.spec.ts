import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

for (const theme of ["light", "dark"])
	test(`Scoped questions, moderation and direct messages ${theme}`, async ({
		page,
	}) => {
		test.setTimeout(90000);
		const server = await preview({
			configFile: false,
			preview: { host: "127.0.0.1", port: 5212, strictPort: true },
		});
		try {
			await page.addInitScript(
				(value) => localStorage.setItem("academy.theme", value),
				theme,
			);
			const uuid = () => crypto.randomUUID();
			const id = uuid(),
				scope = uuid(),
				lesson = `lesson:${scope}:${uuid()}:${uuid()}`,
				dm = `dm:${uuid()}:${uuid()}`,
				at = new Date().toISOString();
			const base = "http://127.0.0.1:5212";
			const room = {
				writable: true,
				context: "Engineering",
				unread: 0,
				muted: false,
			};
			const question = {
				id: uuid(),
				author: id,
				body: "How should I handle validation?",
				at,
				name: "Alex Morgan",
				revision: 1,
				verified: false,
				reply: null,
			};
			const answer = {
				...question,
				id: uuid(),
				author: uuid(),
				name: "Rita Ellis",
				body: "Validate on the server.",
				verified: true,
			};
			let role = "learner",
				reported = false,
				blocked = false,
				reviewed = false;
			await page.route(/^https:\/\//, (r) => r.abort());
			await page.route("**/api/v1/**", (r) => {
				const req = r.request(),
					url = new URL(req.url()),
					path = url.pathname;
				const json = (value: unknown) => r.fulfill({ json: value });
				if (path.endsWith("/me"))
					return json({
						id,
						name: "Alex Morgan",
						email: "synthetic@example.invalid",
						locale: "en",
						timezone: "Africa/Lagos",
						enabledMfa: true,
						verifiedMfa: true,
						requiresMfa: false,
						grants: [{ id, role, scope, label: "Engineering" }],
					});
				if (path.endsWith("/channels"))
					return json(
						url.searchParams.has("scope")
							? [
									{
										...room,
										kind: "lesson",
										title: "Handling input",
										id: lesson,
									},
								]
							: [
									{
										...room,
										kind: "track",
										title: "Engineering",
										id: `track:${scope}`,
									},
									...(role === "learner"
										? [
												{
													...room,
													kind: "dm",
													title: "Rita Ellis",
													id: dm,
													blocked,
												},
											]
										: []),
								],
					);
				if (path.endsWith("/threads"))
					return json({
						items: [{ question, resolved: false, answers: 1 }],
						writable: true,
						mentor: role === "mentor",
						next: null,
					});
				if (path.endsWith("/posts"))
					return json({
						items: [
							reported
								? {
										...answer,
										body: null,
										author: null,
										name: "",
										verified: false,
									}
								: answer,
						],
						next: null,
					});
				if (path.endsWith("/reports") && req.method() === "POST") {
					reported = req.postDataJSON().target === answer.id;
					return json({});
				}
				if (path.endsWith("/reports"))
					return json([
						{
							id: uuid(),
							kind: "post",
							category: "spam",
							reason: "Repeated posting",
							content: answer.body,
							room: "Engineering",
							at,
							status: reviewed ? "dismiss" : "pending",
							revision: 1,
							muted: false,
						},
					]);
				if (path.endsWith("/actions")) {
					reviewed = req.postDataJSON().action === "dismiss";
					return json({});
				}
				if (path.endsWith("/messages")) return json({ items: [], more: false });
				if (path.endsWith("/files"))
					return json([
						{ id: uuid(), mime: "application/pdf", bytes: 12000, at },
					]);
				if (path.endsWith("/block")) {
					blocked = req.postDataJSON().blocked;
					return json({ blocked });
				}
				return json([]);
			});
			await page.routeWebSocket("**/api/v1/chat", (ws) =>
				ws.onMessage((raw) =>
					ws.send(
						JSON.stringify({
							v: 1,
							channelId: JSON.parse(String(raw)).channelId,
							event: "subscribed",
							cursor: 0,
						}),
					),
				),
			);
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto(`${base}/app/community#channel=${lesson}`);
			await expect(page.getByText(question.body)).toBeVisible();
			await checkLayout(page, `questions-${theme}`);
			await page.getByText(question.body).click();
			await expect(page.getByText("Verified by mentor")).toBeVisible();
			await checkLayout(page, `answers-${theme}`);
			const button = (name: string) =>
				page.getByRole("button", { name, exact: true });
			await button("Report").click();
			const dialog = page.getByRole("dialog");
			await dialog.locator("select").selectOption("spam");
			await dialog.locator("textarea").fill("Repeated posting");
			await dialog.getByRole("button", { name: "Report", exact: true }).click();
			await expect(
				page.getByText("This content is unavailable."),
			).toBeVisible();
			await page.goto(`${base}/app/community#channel=${dm}`);
			await button("Attach reviewed file").click();
			await dialog.getByText(/application\/pdf/).click();
			await expect(page.getByText("Reviewed attachment")).toBeVisible();
			await checkLayout(page, `direct-${theme}`);
			await button("Block conversation").click();
			await button("Confirm").click();
			await expect(button("Unblock conversation")).toBeVisible();
			await expect(button("Attach reviewed file")).toHaveCount(0);
			for (role of ["mentor", "lead", "admin"]) {
				await page.goto(`${base}/admin/${role}/community`);
				await button("Reported messages and posts").click();
				await dialog.getByText(/Engineering.*Spam/).click();
				await checkLayout(page, `reports-${role}-${theme}`);
				if (role === "admin") {
					await dialog.locator("select").selectOption("dismiss");
					await dialog.locator("textarea").fill("Verified answer");
					await button("Confirm").click();
					await expect(dialog.getByText("Changes saved")).toBeVisible();
					expect(reviewed).toBe(true);
				}
			}
		} finally {
			await server.close();
		}
	});
