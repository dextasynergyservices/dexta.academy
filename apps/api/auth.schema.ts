// Only schema generation imports this module. No listener or provider connections.
import { betterAuth } from "better-auth";
import { randomBytes } from "node:crypto";
import { authOptions } from "./src/auth-options.js";
export const auth = betterAuth({
	...authOptions,
	secret: randomBytes(48).toString("hex"),
	baseURL: "http://localhost:3000",
	emailAndPassword: { enabled: true },
});
