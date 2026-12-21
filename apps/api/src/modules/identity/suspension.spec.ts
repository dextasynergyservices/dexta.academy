import { describe, it, expect } from "vitest";
import { AuthorizationService, type Actor } from "./session.service.js";
function actor(role: string, verifiedMfa = true): Actor {
	return {
		id: "synthetic",
		sessionId: "session",
		name: "Test",
		email: "actor@example.invalid",
		locale: "en",
		timezone: "UTC",
		theme: null,
		enabledMfa: true,
		verifiedMfa,
		staffAuthorized: verifiedMfa,
		requiresMfa: !verifiedMfa,
		grants: [{ id: "grant", role, scope: "a", label: "Synthetic" }],
	};
}
describe("suspension policy", () => {
	it.each(["mentor", "evaluator", "talent", "learner"])(
		"denies both suspension actions for %s",
		(role) => {
			const user = actor(role);
			expect(
				AuthorizationService.permits(user, "a", "suspend-learner", "learner"),
			).toBe(false);
			expect(AuthorizationService.permits(user, "", "manage")).toBe(false);
		},
	);
	it("requires the exact lead assignment, verified MFA and a learner target", () => {
		const lead = actor("lead");
		expect(
			AuthorizationService.permits(lead, "a", "suspend-learner", "learner"),
		).toBe(true);
		expect(
			AuthorizationService.permits(lead, "b", "suspend-learner", "learner"),
		).toBe(false);
		expect(
			AuthorizationService.permits(lead, "a", "suspend-learner", "mentor"),
		).toBe(false);
		expect(
			AuthorizationService.permits(
				actor("lead", false),
				"a",
				"suspend-learner",
				"learner",
			),
		).toBe(false);
		expect(AuthorizationService.permits(lead, "", "manage")).toBe(false);
		expect(AuthorizationService.permits(actor("admin"), "", "manage")).toBe(
			true,
		);
		expect(
			AuthorizationService.permits(actor("admin", false), "", "manage"),
		).toBe(false);
	});
});
