import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { checkLayout } from "./responsive.js";

for (const theme of ["light", "dark"])
	test(`notification inbox, permissions and reconnect ${theme}`, async ({
		page,
	}) => {
		test.setTimeout(160000);
		const server = await preview({
			configFile: false,
			preview: { host: "127.0.0.1", port: 5213, strictPort: true },
		});
		try {
			await page.addInitScript(
				(value) => localStorage.setItem("academy.theme", value),
				theme,
			);
			const id = crypto.randomUUID(),
				scope = crypto.randomUUID(),
				base = "http://127.0.0.1:5213";
			let role = "learner",
				preferences = {
					revision: 0,
					mention: true,
					reply: true,
					team: true,
					feedback: true,
					digest: false,
				},
				disconnect = () => {},
				event = () => {};
			const items = ["release", "workshop", "mention", "team", "feedback"].map(
				(kind, i) => ({
					kind,
					id: crypto.randomUUID(),
					created: new Date(Date.now() - i * 3600000).toISOString(),
					read: i > 2,
				}),
			);
			const count = () => items.filter((x) => !x.read).length;
			await page.route(/^https:\/\//, (r) => r.abort());
			await page.route("**/api/v1/**", (r) => {
				const url = new URL(r.request().url()),
					path = url.pathname;
				const json = (data: unknown) => r.fulfill({ json: data });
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
				if (path.endsWith("/count")) return json({ unread: count() });
				if (path.endsWith("/notifications")) {
					const filtered = items.filter(
						(x) => url.searchParams.get("filter") !== "unread" || !x.read,
					);
					const offset = url.searchParams.has("before") ? 3 : 0;
					return json({
						items: filtered.slice(offset, offset + 3),
						next: filtered.length > offset + 3 ? filtered[2].id : null,
						unread: count(),
						preferences,
						...(role === "admin" ? { deliveryFailed: true } : {}),
					});
				}
				if (path.endsWith("/preferences")) {
					preferences = {
						...r.request().postDataJSON(),
						revision: preferences.revision + 1,
					};
					return json(preferences);
				}
				if (path.endsWith("/read")) {
					const body = r.request().postDataJSON();
					for (const x of items)
						if (x.id === body.id || body.through) x.read = true;
					return json({ unread: count() });
				}
				if (path.endsWith("/destination"))
					return r.fulfill({ status: 404, json: {} });
				return json([]);
			});
			await page.routeWebSocket("**/api/v1/notifications/live", (ws) => {
				disconnect = () => ws.close({ code: 1013 });
				event = () =>
					ws.send(JSON.stringify({ v: 1, event: "notification.created" }));
				ws.send(JSON.stringify({ v: 1, event: "notification.ready" }));
			});
			const button = (name: string) =>
				page.getByRole("button", { name, exact: true });
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto(`${base}/app/community`);
			await button("Notifications, 3 unread").click();
			const dialog = page.getByRole("dialog");
			await expect(
				dialog.getByText("Workshop reminder", { exact: true }),
			).toBeVisible();
			await checkLayout(page, `inbox-${theme}`);
			await button("Older").click();
			await expect(
				dialog.getByText("Feedback is available", { exact: true }),
			).toBeVisible();
			await button("Newer").click();
			await button("Mark as read · You were mentioned").click();
			await button("Unread (2)").click();
			await dialog.getByText("Workshop reminder", { exact: true }).click();
			await expect(dialog.getByRole("alert")).toBeVisible();
			await button("Mark all as read").click();
			await expect(dialog.getByText("You’re all caught up.")).toBeVisible();
			await button("Notification preferences").click();
			await checkLayout(page, `inbox-settings-${theme}`);
			await dialog.getByLabel("Daily summary of unread activity").check();
			await button("Save preferences").click();
			await expect(dialog.getByText("Preferences saved")).toBeVisible();
			expect(preferences.digest).toBe(true);
			items[1].read = false;
			event();
			await expect(button("Unread (1)")).toBeVisible();
			disconnect();
			items[0].read = false;
			await expect(button("Unread (2)")).toBeVisible({ timeout: 12000 });
			for (role of ["mentor", "evaluator", "lead", "talent", "admin"]) {
				await page.goto(`${base}/admin/${role}/overview#notifications`);
				await expect(
					dialog.getByText("Learning schedule updated", { exact: true }),
				).toBeVisible();
				await checkLayout(page, `inbox-${role}-${theme}`);
				if (role === "admin")
					await expect(dialog.getByRole("alert")).toContainText(
						"Email deliveries",
					);
			}
		} finally {
			await server.close();
		}
	});
