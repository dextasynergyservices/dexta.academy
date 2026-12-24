import {
	createAcademyClient,
	expandedJson,
	reviewQueue,
	staffList,
} from "@dexta/pkg-contracts";
import type { INestApplication } from "@nestjs/common";
import { Controller, Get, Post } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";
import { operation } from "./operation.js";

const scope = crypto.randomUUID();
const workshop = {
	id: crypto.randomUUID(),
	cohort: "Synthetic cohort",
	label: "Practice",
	date: "2026-12-24",
};
@Controller("api/v1")
class Fixture {
	@Get("staff")
	@operation(
		"getStaffScopes",
		"Synthetic scopes",
		"staff",
		staffList,
		undefined,
		false,
		true,
	)
	staff() {
		return { scopes: [], workshops: [{ ...workshop, scope }] };
	}
	@Post("reviews/queue")
	@operation("queue", "Synthetic queue", "reviewer", reviewQueue)
	queue() {
		return {
			rows: [],
			total: 0,
			staff: [],
			assigned: 2,
			pending: 1,
			unverified: 1,
		};
	}
}
let app: INestApplication;
beforeAll(async () => {
	const module = await Test.createTestingModule({
		controllers: [Fixture],
	}).compile();
	app = module.createNestApplication();
	await app.listen(0, "127.0.0.1");
});
afterAll(async () => {
	await app?.close();
});
it.each(["*/*", "application/json", `application/json, ${expandedJson};q=0.2`])(
	"keeps the original closed schemas for %s",
	async (accept) => {
		const response = await request(app.getHttpServer())
			.get("/api/v1/staff")
			.set("Accept", accept)
			.expect("Content-Type", /application\/json/)
			.expect("Vary", /Accept/)
			.expect(200);
		expect(response.body).toEqual({ scopes: [], workshops: [workshop] });
		await request(app.getHttpServer())
			.post("/api/v1/reviews/queue")
			.set("Accept", accept)
			.expect(200, { rows: [], total: 0, staff: [] });
	},
);
it("serves nested and top-level additions to the current web client", async () => {
	const api = createAcademyClient(await app.getUrl());
	const response = await api.GET("/api/v1/staff");
	expect(response.response.headers.get("content-type")).toContain(expandedJson);
	expect(response.data).toEqual({
		scopes: [],
		workshops: [{ ...workshop, scope }],
	});
	const queue = await api.POST("/api/v1/reviews/queue", {
		body: { scope, filter: "all", page: 0 },
	});
	expect(queue.data).toMatchObject({ assigned: 2, pending: 1, unverified: 1 });
});
