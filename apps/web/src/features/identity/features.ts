import { createContext } from "react";
import type { Member } from "./client";
export const defaults = {
	graduation: import.meta.env.DEV,
	talent: import.meta.env.DEV,
	certificates: import.meta.env.DEV,
};
export const WorkspaceFeatures =
	createContext<NonNullable<Member["features"]>>(defaults);
