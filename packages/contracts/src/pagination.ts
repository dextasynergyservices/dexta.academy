import { z } from "zod";
export const pageSize = z.enum(["10", "20", "50"]);
export const nameSort = z.enum(["name", "-name"]);
export const rosterSort = z.enum([
	...nameSort.options,
	"track",
	"-track",
	"state",
	"-state",
]);
