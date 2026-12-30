import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, trace: "off" });

test("invitation and reset forms stay unavailable without verification", async ({
	page,
}) => {
	const requests: string[] = [];
	await page.route("**/api/**", (route) => {
		requests.push(new URL(route.request().url()).pathname);
		return route.abort();
	});
	const submit = page.locator('form button[type="submit"]');
	await page.goto("/invite#token=synthetic-invitation");
	await expect(page.getByLabel("Full name")).toBeVisible();
	await expect(page.getByLabel("Time zone")).not.toHaveValue("");
	await expect(
		page.getByLabel(/acknowledge the program policy/),
	).toHaveAttribute("required", "");
	await expect(page.getByLabel(/New password/)).toBeVisible();
	await page.getByLabel(/already signed in/).check();
	await expect(page.getByLabel(/New password/)).toHaveCount(0);
	await expect(submit).toBeDisabled();
	await page.goto("/login");
	await page.getByRole("link", { name: "Forgot password?" }).click();
	await expect(page.getByLabel("Email address")).toBeVisible();
	await expect(submit).toBeDisabled();
	await page.goto("/reset#token=synthetic-reset");
	await expect(page.getByLabel(/New password/)).toBeVisible();
	await expect(page.getByLabel("Email address")).toHaveCount(0);
	await expect(page.getByText(/Security check unavailable/)).toBeVisible();
	await expect(submit).toBeDisabled();
	expect(requests).toEqual([]);
});

test("rejected MFA challenges keep staff outside their workspace", async ({
	page,
}) => {
	const calls: string[] = [];
	await page.route("**/api/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		calls.push(path);
		if (path === "/api/auth/sign-in/email")
			return route.fulfill({ json: { mfa: true } });
		return route.fulfill({ status: 401, json: {} });
	});
	await page.goto("/login");
	await page.getByLabel("Email address").fill("synthetic@example.invalid");
	await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
	const submit = page.locator('form button[type="submit"]');
	await submit.click();
	const field = page.getByLabel("Authenticator or recovery code");
	const error = page.getByText(/couldn’t verify that code/);
	await field.fill("000000");
	await submit.click();
	await expect(error).toBeVisible();
	await page.getByLabel("Use a recovery code").check();
	await field.fill("synthetic-invalid");
	await submit.click();
	await expect
		.poll(() => calls)
		.toEqual([
			"/api/auth/sign-in/email",
			"/api/auth/two-factor/verify-totp",
			"/api/auth/two-factor/verify-backup-code",
		]);
	await expect(submit).toBeEnabled();
	await expect(error).toBeVisible();
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("sign-in separates outages from neutral credential errors", async ({
	page,
}) => {
	let status = 503;
	await page.route("**/api/auth/sign-in/email", (r) =>
		r.fulfill({ status, json: { message: "Account not found" } }),
	);
	await page.goto("/login");
	const email = page.getByLabel("Email address");
	await email.fill("invalid");
	await email.blur();
	await expect(page.getByText(/Enter a valid email address/)).toBeVisible();
	await email.fill("synthetic@example.invalid");
	await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
	const submit = page.locator('form button[type="submit"]');
	await submit.click();
	await expect(page.getByText(/temporarily unavailable/)).toBeVisible();
	for (status of [401, 403]) {
		await submit.click();
		await expect(page.getByText(/Incorrect email or password/)).toBeVisible();
		await expect(page.getByText("Account not found")).toHaveCount(0);
	}
	status = 429;
	await submit.click();
	await expect(page.getByText(/Too many requests/)).toBeVisible();
});
