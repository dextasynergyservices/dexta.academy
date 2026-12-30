import { ForbiddenException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import express from "express";
import { expect, it, vi } from "vitest";
import { DatabaseService } from "./database.js";
import { CohortsService } from "./modules/cohorts/cohorts.service.js";
import { ContentService } from "./modules/content/content.service.js";
import { EnrollmentsService } from "./modules/enrollments/enrollments.service.js";
import { SessionService } from "./modules/identity/identity.module.js";

it("narrows searches to the selected grant and refuses missing roles or unverified staff", async () => {
	const query = vi.fn(async (_sql: string, _params: unknown[]) => ({
		rows: [],
	}));
	const tx = { query };
	const actor = {
		id: crypto.randomUUID(),
		staffAuthorized: true,
		grants: [
			{ role: "admin", scope: crypto.randomUUID() },
			{ role: "lead", scope: crypto.randomUUID() },
		],
	};
	const module = await Test.createTestingModule({
		providers: [
			ContentService,
			CohortsService,
			EnrollmentsService,
			{ provide: SessionService, useValue: { current: async () => actor } },
			{
				provide: DatabaseService,
				useValue: {
					db: {
						transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
					},
				},
			},
		],
	}).compile();
	try {
		const lead = actor.grants[1].scope;
		const search = module.get(ContentService);
		const roster = module.get(EnrollmentsService);
		const cohorts = module.get(CohortsService);
		const req = express.request;
		await search.search(req, { workspace: "lead", q: "Test" });
		expect(query.mock.calls[0][1]).toEqual([false, [lead], "Test"]);
		query.mockClear();
		await cohorts.list(req, { q: "Test" }, "lead");
		expect(query.mock.calls[0][1].slice(0, 2)).toEqual([false, [lead]]);
		query.mockClear();
		await roster.list(req, { q: "Test" }, undefined, "lead");
		expect(query.mock.calls[0][1].slice(0, 3)).toEqual([false, [lead], []]);
		query.mockClear();
		await expect(
			roster.list(req, { q: "Test" }, undefined, "mentor"),
		).rejects.toBeInstanceOf(ForbiddenException);
		actor.grants.shift();
		await expect(cohorts.list(req, {}, "admin")).rejects.toBeInstanceOf(
			ForbiddenException,
		);
		await expect(
			search.search(req, { workspace: "admin", q: "Test" }),
		).rejects.toBeInstanceOf(ForbiddenException);
		actor.staffAuthorized = false;
		await expect(
			search.search(req, { workspace: "lead", q: "Test" }),
		).rejects.toBeInstanceOf(ForbiddenException);
		expect(query).not.toHaveBeenCalled();
	} finally {
		await module.close();
	}
});
