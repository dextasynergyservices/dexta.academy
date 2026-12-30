import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

for (const theme of ["light", "dark"])
	test(
		"community " +
			theme +
			" recovers lost acknowledgement, replies and revocation",
		async ({ page }) => {
			const server = await preview({
				configFile: false,
				preview: { host: "127.0.0.1", port: 5211, strictPort: true },
			});
			try {
				await page.addInitScript(
					(value) => localStorage.setItem("academy.theme", value),
					theme,
				);
				const id = crypto.randomUUID(),
					team = `team:${crypto.randomUUID()}`,
					track = `track:${crypto.randomUUID()}`,
					name = "Alex Morgan";
				const first = {
					channelId: team,
					id: crypto.randomUUID(),
					author: crypto.randomUUID(),
					name: "Rita Ellis",
					at: new Date().toISOString(),
					body: "Review the registration flow",
					clientMessageId: crypto.randomUUID(),
					cursor: 2,
					reply: null,
					quote: null,
				};
				const earlier = {
					...first,
					id: crypto.randomUUID(),
					clientMessageId: crypto.randomUUID(),
					cursor: 1,
					body: "Earlier discussion",
				};
				const items = [first];
				let reads = 0,
					recovered = false,
					role = "learner";
				await page.route(/^https:\/\//, (r) => r.abort());
				await page.route("**/api/v1/**", (r) => {
					const req = r.request(),
						url = new URL(req.url()),
						path = decodeURIComponent(url.pathname);
					const json = (value: unknown) => r.fulfill({ json: value });
					if (path.endsWith("/me"))
						return json({
							id,
							name,
							email: "synthetic@example.invalid",
							locale: "en",
							timezone: "Africa/Lagos",
							enabledMfa: true,
							verifiedMfa: true,
							requiresMfa: false,
							grants: [{ id, role, scope: id, label: "Engineering" }],
						});
					if (path.endsWith("/channels") && role === "admin") return json([]);
					if (path.endsWith("/channels") && role === "lead")
						return json([
							{
								id: track,
								kind: "track",
								title: "Engineering",
								context: "Sample cohort",
								writable: true,
								unread: 0,
								muted: false,
							},
						]);
					if (path.endsWith("/channels"))
						return json([
							{
								id: track,
								kind: "track",
								title: "Engineering",
								context: "Sample cohort",
								writable: true,
								unread: 0,
								muted: false,
							},
							{
								id: team,
								kind: "team",
								title: "Team 04",
								context: "Community events",
								writable: true,
								unread: 1,
								muted: false,
							},
						]);
					if (path.endsWith("/message-actions")) {
						const action = req.postDataJSON();
						return json({
							...first,
							pinned: action.enabled,
							mine: action.emoji,
							reactions: action.emoji
								? [{ emoji: action.emoji, count: 1 }]
								: [],
						});
					}
					if (path.endsWith("/messages")) {
						if (url.searchParams.has("q"))
							return json({ items: [earlier], more: false });
						if (url.searchParams.has("pins"))
							return json({ items: [{ ...first, pinned: true }], more: false });
						const cursor = Number(url.searchParams.get("cursor"));
						if (url.searchParams.get("direction") === "before" && cursor === 2)
							return json({ items: [earlier], more: false });
						if (url.searchParams.get("direction") === "after" && cursor === 2)
							recovered = true;
						return json({
							items: items.filter(
								(x) => path.includes(x.channelId) && x.cursor > cursor,
							),
							more: !cursor && path.includes(team),
						});
					}
					if (path.endsWith("/read-markers")) {
						reads++;
						return json({ cursor: req.postDataJSON().cursor, muted: false });
					}
					return json([]);
				});
				let disconnect = () => {};
				await page.routeWebSocket("**/api/v1/chat", (ws) => {
					disconnect = () => ws.close({ code: 4003 });
					ws.onMessage((raw) => {
						const frame = JSON.parse(String(raw));
						const emit = (data: object) =>
							ws.send(
								JSON.stringify({ v: 1, channelId: frame.channelId, ...data }),
							);
						if (frame.event === "subscribe") {
							emit({ event: "subscribed", cursor: items.length + 1 });
							return;
						}
						if (frame.event !== "message.send") return;
						const message = {
							...first,
							...frame.data,
							id: crypto.randomUUID(),
							author: id,
							name,
							cursor: items.length + 2,
							quote: frame.data.reply === first.id ? first.body : null,
						};
						items.push(message);
						if (items.length === 2) {
							void ws.close({ code: 1013 });
							return;
						}
						emit({ event: "ack", message });
						emit({ event: "message.created", message });
					});
				});
				await page.setViewportSize({ width: 390, height: 844 });
				const base = "http://127.0.0.1:5211";
				await page.goto(`${base}/app/community`);
				await page.getByRole("link", { name: /Team 04/ }).click();
				await expect(page.getByText(first.body)).toBeVisible();
				const incoming = page
					.locator('.chat-message[data-mine="false"]')
					.first();
				await expect(
					page.getByText("Unread messages", { exact: true }),
				).toBeVisible();
				const sendButton = page.getByRole("button", { name: "Send message" });
				for (const height of [844, 490]) {
					await page.setViewportSize({ width: 390, height });
					await expect
						.poll(() =>
							sendButton.evaluate((button) => {
								const r = button.getBoundingClientRect();
								return (
									r.bottom <=
										(document.querySelector(".bottom")?.getBoundingClientRect()
											.top ?? innerHeight) && r.top > 0
								);
							}),
						)
						.toBe(true);
				}
				await page.setViewportSize({ width: 390, height: 844 });
				await page.getByRole("button", { name: "Expand composer" }).click();
				await page.getByRole("button", { name: "Collapse composer" }).click();
				if (await page.evaluate(() => matchMedia("(hover:none)").matches)) {
					await incoming
						.getByRole("button", { name: "Message actions for Rita Ellis" })
						.tap();
				} else await incoming.hover();
				await incoming
					.getByRole("button", { name: "React to message" })
					.click();
				await page
					.getByRole("dialog")
					.getByRole("button", { name: "👍" })
					.click();
				await expect(incoming.locator(".reaction-tally")).toContainText("1");
				await incoming.hover();
				await incoming.getByRole("button", { name: "Pin for me" }).click();
				await expect(incoming.getByText("Pinned")).toBeVisible();
				await page.getByRole("button", { name: "My pins" }).click();
				await expect(page.getByRole("dialog")).toContainText(first.body);
				await page.keyboard.press("Escape");
				await page
					.getByRole("button", { name: "Search this conversation" })
					.click();
				await page.getByRole("dialog").getByRole("searchbox").fill("Earlier");
				await page
					.getByRole("dialog")
					.getByRole("button", { name: "Search", exact: true })
					.click();
				await expect(page.getByRole("dialog")).toContainText(earlier.body);
				await page.keyboard.press("Escape");
				await incoming.hover();
				await page
					.getByRole("button", { name: /Reply · Rita/ })
					.click({ timeout: 6000 });
				const field = page.getByRole("textbox", { name: /Write a message/ });
				await field.fill("My first reply");
				await page.getByRole("button", { name: "Send message" }).click();
				await expect.poll(() => recovered).toBeTruthy();
				await expect(
					page.getByText("My first reply", { exact: true }),
				).toHaveCount(1);
				await incoming.hover();
				await page
					.getByRole("button", { name: /Mention · Rita/ })
					.click({ timeout: 6000 });
				await expect(field).toHaveValue("@Rita Ellis ");
				await field.fill("@ev");
				await page
					.getByRole("option", { name: "everyone", exact: true })
					.click();
				await expect(field).toHaveValue("@everyone ");
				await page.getByRole("button", { name: "Insert emoji" }).click();
				await page.getByRole("button", { name: "🎉" }).click();
				await expect(field).toHaveValue("@everyone 🎉");
				await field.fill("Hi @Ri");
				await expect(
					page.getByRole("option", { name: "Rita Ellis" }),
				).toBeVisible();
				await field.press("Enter");
				await expect(field).toHaveValue("Hi @Rita Ellis ");
				await field.press("End");
				await field.pressSequentially("ready");
				await expect(field).toHaveValue("Hi @Rita Ellis ready");
				await page.getByRole("button", { name: "Send message" }).click();
				await expect(page.getByText("Sent", { exact: true })).toHaveCount(2);
				await expect.poll(() => reads).toBeGreaterThan(0);
				await expect(page.locator(".chat-message[data-mine=true]")).toHaveCount(
					2,
				);
				await page.getByRole("button", { name: "Add an HTTPS link" }).click();
				const link = page.getByRole("textbox", { name: "Add an HTTPS link" });
				await link.fill("javascript:alert(1)");
				await expect(
					page.getByRole("button", { name: "Insert", exact: true }),
				).toBeDisabled();
				await link.fill("https://example.invalid/demo");
				await page.getByRole("button", { name: "Insert", exact: true }).click();
				await page.getByRole("button", { name: "Send message" }).click();
				await expect(
					page.getByRole("link", { name: "https://example.invalid/demo" }),
				).toHaveAttribute("rel", /noreferrer/);
				await page.getByRole("button", { name: "Earlier messages" }).click();
				await expect(page.getByText(earlier.body, { exact: true })).toHaveCount(
					1,
				);
				await expect(
					page.getByRole("button", { name: "Earlier messages" }),
				).toHaveCount(0);
				await expect(
					page.getByText("My first reply", { exact: true }),
				).toHaveCount(1);
				await field.fill("Unsent draft");
				await checkLayout(page, `chat-${theme}`);
				await page.getByRole("link", { name: "Back to channels" }).click();
				const search = page.getByRole("searchbox", {
					name: "Find a conversation",
				});
				await search.fill("missing-room");
				await expect(
					page.getByText("No matching conversations."),
				).toBeVisible();
				await search.fill("Team 04");
				await page.getByRole("link", { name: /Team 04/ }).click();
				await expect(field).toHaveValue("Unsent draft");
				await expect(
					page.getByText("Connected", { exact: true }),
				).toBeVisible();
				await disconnect();
				await expect(
					page.getByText("This channel is no longer available to you."),
				).toBeVisible();
				await expect(field).toHaveCount(0);
				role = "mentor";
				await page.goto(`${base}/admin/mentor/community#channel=${team}`);
				await expect(
					page.getByText("My first reply", { exact: true }),
				).toBeVisible();
				await checkLayout(page, `mentor-chat-${theme}`);
				role = "lead";
				await page.goto(`${base}/admin/lead/community`);
				await expect(
					page.getByRole("link", { name: /Engineering/ }),
				).toBeVisible();
				await checkLayout(page, `lead-channels-${theme}`);
				role = "admin";
				await page.goto(`${base}/admin/admin/community`);
				await expect(
					page.getByText("No available channels yet."),
				).toBeVisible();
				await checkLayout(page, `admin-channels-${theme}`);
			} finally {
				await server.close();
			}
		},
	);
