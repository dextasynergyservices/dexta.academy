import type { policy } from "@dexta/pkg-contracts";

type Policy = ReturnType<typeof policy.parse>;
type Components = {
	daily: number;
	assessments: number;
	weekly: number;
	team: number;
	individual: number;
	defence: number;
	professionalism: number;
};
export function finalGrade(p: Policy, c: Partial<Components>) {
	const {
		daily,
		assessments,
		weekly,
		team,
		individual,
		defence,
		professionalism,
	} = c;
	if (
		daily == null ||
		assessments == null ||
		weekly == null ||
		team == null ||
		individual == null ||
		defence == null ||
		professionalism == null
	)
		return null;
	const capstone =
		(p.teamPercent * team + (100 - p.teamPercent) * individual) / 100;
	const w = p.weights;
	return (
		(daily * w.daily +
			assessments * w.assessments +
			weekly * w.weekly +
			capstone * w.capstone +
			defence * w.defence +
			professionalism * w.professionalism) /
		100
	);
}
export function readiness(
	p: Policy,
	overall: number | null,
	levels: number[],
	evidence: {
		requiredProjects?: number;
		projects?: number;
		capstone?: boolean;
		defence?: number;
		attendance?: number;
	} = {},
) {
	const gates = [];
	if (overall === null || overall < p.pass) gates.push("overall");
	if ((evidence.projects ?? 0) < (evidence.requiredProjects ?? 3))
		gates.push("projects");
	if (!evidence.capstone) gates.push("capstone");
	if (evidence.defence === undefined || evidence.defence < p.defenceMinimum)
		gates.push("defence");
	if (!levels.length || levels.some((x) => x === 0 || x < p.minimumCompetency))
		gates.push("skills");
	if ((evidence.attendance ?? 0) < p.workshops) gates.push("attendance");
	return gates;
}
