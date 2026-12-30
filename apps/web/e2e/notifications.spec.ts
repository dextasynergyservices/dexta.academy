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
			const batch = crypto.randomUUID();
			const items = [
				"release",
				"workshop",
				"mention",
				...Array<string>(7).fill("team"),
				"feedback",
			].map((kind, i) => ({
				kind,
				id: crypto.randomUUID(),
				group: kind === "team" ? batch : undefined,
				created: new Date(
					Date.now() - (i < 3 ? i * 60000 : i === 10 ? 172800000 : 86400000),
				).toISOString(),
				read: i > 2,
			}));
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
				if (path.endsWith("/count"))
					return json({
						unread: count(),
						badges: items[2].read
							? []
							: [{ role: "learner", page: "community", count: 1 }],
					});
				if (path.endsWith("/notifications")) {
					const filtered = items.filter(
						(x) =>
							(!url.searchParams.get("kind") ||
								url.searchParams.get("kind") === x.kind) &&
							(url.searchParams.get("filter") !== "unread" || !x.read),
					);
					const before = url.searchParams.get("before");
					const size = Number(url.searchParams.get("size"));
					const offset = filtered.findIndex((item) => item.id === before) + 1;
					const rows = filtered.slice(offset, offset + size);
					return json({
						items: rows,
						next: filtered.length > offset + size ? rows.at(-1)?.id : null,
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
				if (path.endsWith(`/${items[0].id}/destination`))
					return json({
						role: "learner",
						page: "community",
						room: `team:${scope}`,
						target: "message",
						record: batch,
					});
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
			await page.setViewportSize({ width: 1280, height: 844 });
			await expect(
				page
					.locator(".nav-sections")
					.getByLabel("1 unread notification")
					.first(),
			).toBeVisible();
			await page.setViewportSize({ width: 390, height: 844 });
			await button("Notifications, 3 unread").click();
			const dialog = page.getByRole("dialog");
			await expect(
				dialog.getByText("Workshop reminder", { exact: true }),
			).toBeVisible();
			await checkLayout(page, `inbox-${theme}`);
			await button("Notification centre").click();
			await expect(
				dialog.getByRole("heading", { name: "Notification centre" }),
			).toBeVisible();
			await expect(
				dialog.getByText("Yesterday", { exact: true }),
			).toBeVisible();
			await expect(dialog.getByText("Earlier", { exact: true })).toBeVisible();
			await dialog.getByText("7 updates").click();
			await expect(
				dialog.getByText("Your team has changed", { exact: true }),
			).toHaveCount(7);
			await button("Workshops").click();
			await expect(dialog.locator(".inbox-row")).toHaveCount(1);
			await checkLayout(page, `centre-${theme}`);
			await button("All categories").click();
			const size = dialog.getByRole("combobox", { name: "Rows per page" });
			await expect(size).toHaveValue("20");
			await expect(button("Next page")).toBeDisabled();
			await size.selectOption("10");
			await expect(
				dialog.getByText("Feedback is available", { exact: true }),
			).toHaveCount(0);
			await button("Next page").click();
			await expect(dialog.getByText("Page 2", { exact: true })).toBeVisible();
			await expect(
				dialog.getByText("Feedback is available", { exact: true }),
			).toBeVisible();
			await button("Previous page").click();
			await expect(dialog.getByText("Page 1", { exact: true })).toBeVisible();
			await expect(size).toHaveValue("10");
			await size.selectOption("50");
			await expect(button("Next page")).toBeDisabled();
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
			await dialog
				.getByText("Learning schedule updated", { exact: true })
				.click();
			await expect(page).toHaveURL(
				new RegExp(`channel=team:${scope}&message=${batch}`),
			);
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
