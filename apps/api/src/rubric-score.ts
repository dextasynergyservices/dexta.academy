import type * as c from "@dexta/pkg-contracts";
import { UnprocessableEntityException } from "@nestjs/common";
export function score(
	criteria: c.DefenceCase["rubric"]["criteria"],
	values: number[],
) {
	if (values.length !== criteria.length)
		throw new UnprocessableEntityException();
	return (
		(criteria.reduce((sum, item, i) => sum + item.weight * values[i], 0) * 25) /
		criteria.reduce((sum, item) => sum + item.weight, 0)
	);
}
