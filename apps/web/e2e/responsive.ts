import { expect, type Page } from "@playwright/test";
export async function checkLayout(page: Page, screen: string) {
	const original = page.viewportSize();
	try {
		for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
			await page.setViewportSize({ width, height: 844 });
			await page.evaluate(async () => {
				await document.fonts.ready;
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				);
			});
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				`${screen} at ${width}`,
			).toBeLessThanOrEqual(width);
			if ([390, 1280].includes(width))
				await page.screenshot({
					path: `../../docs/evidence/v15/review-${screen}-${width}.png`,
					fullPage: true,
					animations: "disabled",
				});
		}
	} finally {
		if (original) await page.setViewportSize(original);
	}
}
