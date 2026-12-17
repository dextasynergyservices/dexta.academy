import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { existsSync } from "node:fs";

test("production caches only public assets and keeps private routes restricted offline", async ({
	page,
	context,
}) => {
	test.skip(!existsSync("dist/sw.js"), "Build the production web app first");
	const server = await preview({
		configFile: false,
		preview: { host: "127.0.0.1", port: 5200, strictPort: true },
	});
	try {
		const origin = "http://127.0.0.1:5200";
		await page.goto(`${origin}/login`);
		await page.evaluate(async () => {
			await navigator.serviceWorker.ready;
		});
		await context.setOffline(true);
		await page.reload();
		await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
		await page.goto(`${origin}/app/home`);
		await expect(page.getByText("Access restricted")).toBeVisible();
		const urls = await page.evaluate(async () => {
			const requests = await Promise.all(
				(await caches.keys()).map(async (name) =>
					(await caches.open(name)).keys(),
				),
			);
			return requests.flat().map((r) => r.url);
		});
		expect(urls.length).toBeGreaterThan(0);
		for (const url of urls) {
			const entry = new URL(url);
			expect(entry.origin).toBe(origin);
			expect(entry.pathname).toMatch(
				/^\/(index\.html|manifest\.webmanifest|theme\.js|favicon\.svg|academy-\d+\.png|assets\/[^/]+\.(js|css|woff2))$/,
			);
		}
	} finally {
		await context.setOffline(false);
		await server.close();
	}
});
