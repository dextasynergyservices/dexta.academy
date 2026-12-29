import { sessionCookieAttributes } from "./auth-options.js";

describe("session cookie isolation", () => {
	const web = "https://demo-web.onrender.com";
	it("partitions secure cookies for distinct Render sites", () => {
		expect(
			sessionCookieAttributes(web, "https://demo-api.onrender.com"),
		).toEqual({
			httpOnly: true,
			secure: true,
			sameSite: "none",
			partitioned: true,
		});
	});
	it.each([
		[web, web],
		["http://localhost:5173", "http://localhost:3000"],
		["https://web.example.org", "https://api.example.org"],
		[web, "https://demo.onrender.com.example.org"],
		[web, "http://demo-api.onrender.com"],
	])("retains Lax for %s and %s", (frontend, api) => {
		expect(sessionCookieAttributes(frontend, api)).toEqual({
			httpOnly: true,
			sameSite: "lax",
		});
	});
});
