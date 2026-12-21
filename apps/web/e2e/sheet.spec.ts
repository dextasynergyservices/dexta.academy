import { expect, test } from "@playwright/test";

test.use({
	hasTouch: true,
	viewport: { width: 390, height: 844 },
	reducedMotion: "no-preference",
});

test("mobile sheets handle touch dismissal, scrolling and nested dialogs", async ({
	page,
}) => {
	await page.goto("/login");
	const trigger = page.getByRole("button", { name: "Preferences" });
	const sheet = page.getByRole("dialog").last();
	const touch = await page.context().newCDPSession(page);
	async function drag(y: number, distance: number) {
		for (let i = 0; i <= 12; i++) {
			await touch.send("Input.dispatchTouchEvent", {
				type: i === 0 ? "touchStart" : "touchMove",
				touchPoints: [{ x: 195, y: y + (distance * i) / 12 }],
			});
		}
		await touch.send("Input.dispatchTouchEvent", {
			type: "touchEnd",
			touchPoints: [],
		});
	}
	async function settle() {
		await expect(sheet).toBeVisible();
		await expect(sheet).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
	}
	await trigger.tap();
	await settle();
	const box = await sheet.boundingBox();
	if (!box) throw Error("Missing sheet");
	expect(box.width).toBe(390);
	expect(box.y + box.height).toBeCloseTo(844, 0);
	await page.screenshot({
		path: "../../docs/evidence/v15/preferences-sheet.png",
	});
	await drag(box.y + 15, 30);
	await settle();
	await sheet.getByRole("button", { name: "Reset" }).tap();
	await expect(sheet).toContainText("Reset preferences?");
	await settle();
	const nested = await sheet.boundingBox();
	if (!nested) throw Error("Missing confirmation");
	await drag(nested.y + 12, nested.height * 0.78);
	await expect(sheet).toContainText("Appearance");
	await settle();
	await drag(box.y + 15, box.height * 0.75);
	await expect(sheet).toHaveCount(0);
	await page.setViewportSize({ width: 390, height: 320 });
	await trigger.tap();
	await settle();
	await drag(265, -145);
	await expect
		.poll(() => sheet.locator(".dialog-body").evaluate((el) => el.scrollTop))
		.toBeGreaterThan(0);
	await expect(sheet).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(sheet).toHaveCount(0);
	await page.setViewportSize({ width: 1280, height: 800 });
	await trigger.click();
	await expect(sheet.locator(".sheet-grip")).toBeHidden();
	await expect(sheet).toHaveCSS("transform", "none");
	const desktop = await sheet.boundingBox();
	if (!desktop) throw Error("Missing dialog");
	expect(desktop.y + desktop.height / 2).toBeCloseTo(400, 0);
	await page.mouse.click(16, 16);
	await expect(sheet).toHaveCount(0);
});
