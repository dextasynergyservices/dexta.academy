import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import { ConflictException } from "@nestjs/common";
import type { z } from "zod";
import { EnrollmentConflict } from "../../errors.js";
import { enrollSelected, remainingSeats } from "../enrollments/index.js";
import { eligiblePeople, peopleAccess } from "./people.js";
import type { Actor } from "./session.service.js";

type Selection = z.infer<typeof c.enrollmentSelection>;
// Apply the same predicates at review and confirmation, including matches on other pages.
const selectionSql = `with eligible as (${eligiblePeople}), rules as (
 select * from jsonb_to_recordset($5::jsonb) as f(q text,unassigned boolean)
), candidates as (
 select e.*, (e.id=any($6::uuid[]) or exists(
 select 1 from rules f where (not f.unassigned or e.unassigned)
 and (strpos(lower(e.name),lower(f.q))>0 or strpos(lower(e.email),lower(f.q))>0)
 )) and not e.id=any($7::uuid[]) as selected
 from eligible e
), summary as (
 select count(*) filter(where selected)::int as count,
 count(*) filter(where id=any($6::uuid[]))::int as included,
 encode(sha256(convert_to($8::text || ':' || coalesce(string_agg(id::text,',' order by id) filter(where selected),''),'UTF8')),'hex') as revision
 from candidates
)`;

async function context(
	tx: Transaction,
	actor: Actor,
	selection: Selection,
	commit: boolean,
	unassigned = false,
) {
	const { scope, filters, include, exclude } = selection;
	const { admin, cohort, leads, seats, capacity } = await peopleAccess(
		tx,
		actor,
		{ scope, unassigned: unassigned || filters.some((f) => f.unassigned) },
		commit,
	);
	if (!cohort) throw new ConflictException();
	const { available, limit } = await remainingSeats(
		tx,
		cohort,
		scope,
		capacity,
		seats,
	);
	return {
		cohort,
		limit,
		available,
		params: [
			admin,
			actor.id,
			cohort,
			leads,
			JSON.stringify(filters),
			include,
			exclude,
			scope,
		],
	};
}

async function changedSelection(
	tx: Transaction,
	cohort: string,
	selection: Selection,
) {
	if (selection.include.length === 1 && !selection.filters.length) {
		const duplicate = await tx.query(
			"select 1 from enrollments where cohort_id=$1 and user_id=$2 and state in ('active','suspended','completed')",
			[cohort, selection.include[0]],
		);
		if (duplicate.rowCount) throw new EnrollmentConflict("alreadyEnrolled");
	}
	throw new ConflictException();
}
export async function previewSelection(
	tx: Transaction,
	actor: Actor,
	query: z.infer<typeof c.enrollmentPreviewQuery>,
) {
	const { selection, filter, selectedOnly } = query;
	const { params, available, cohort, limit } = await context(
		tx,
		actor,
		selection,
		false,
		filter.unassigned,
	);
	const size = Number(query.size);
	const {
		rows: [result],
	} = await tx.query(
		`${selectionSql}, matches as (
 select * from candidates where (not $9::boolean or unassigned)
 and (strpos(lower(name),lower($10))>0 or strpos(lower(email),lower($10))>0)
 ), page as (
 select * from matches where (not $11::boolean or selected) and ($12::uuid is null or id>$12)
 order by id limit $13
 )
 select summary.*, (select count(*)::int from matches) as matching,
 array(select id from matches where id=any($7::uuid[])) as excluded,
 coalesce((select json_agg(page order by id) from page),'[]') as items from summary`,
		[
			...params,
			filter.unassigned,
			filter.q,
			selectedOnly,
			query.after ?? null,
			size + 1,
		],
	);
	if (result.included !== selection.include.length)
		await changedSelection(tx, cohort, selection);
	return c.enrollmentPreviewPage.parse({
		rows: result.items.slice(0, size),
		next: result.items.length > size ? result.items[size - 1].id : null,
		count: result.count,
		revision: result.revision,
		matching: result.matching,
		available,
		excludedMatches: result.excluded,
		full: limit === "insufficientSeats" ? undefined : limit,
	});
}

export async function confirmSelection(
	tx: Transaction,
	actor: Actor,
	data: z.infer<typeof c.bulkEnrollment>,
	request: string,
) {
	const { selection, revision, reason } = data;
	const { params, cohort, available, limit } = await context(
		tx,
		actor,
		selection,
		true,
	);
	const {
		rows: [result],
	} = await tx.query(
		`${selectionSql}
 select summary.*,array(select id from candidates where selected order by id limit $9) as ids from summary`,
		[...params, available],
	);
	if (result.included !== selection.include.length)
		await changedSelection(tx, cohort, selection);
	if (result.count > available) throw new EnrollmentConflict(limit);
	if (!result.count || result.revision !== revision)
		throw new ConflictException();
	return enrollSelected(
		tx,
		cohort,
		selection.scope,
		result.ids,
		actor.id,
		request,
		reason,
	);
}
