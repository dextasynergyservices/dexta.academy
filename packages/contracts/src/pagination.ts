import { z } from "zod";
export const pageSize = z.enum(["10", "20", "50"]);
