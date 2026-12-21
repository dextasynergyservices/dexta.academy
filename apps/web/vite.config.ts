import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { sentryVitePlugin } from "@sentry/vite-plugin";

const upload = Boolean(
	process.env.SENTRY_AUTH_TOKEN &&
		process.env.SENTRY_ORG &&
		process.env.SENTRY_PROJECT &&
		process.env.VITE_SENTRY_RELEASE,
);
export default defineConfig({
	cacheDir:
		process.env.DEXTA_E2E === "true" ? "node_modules/.vite-e2e" : undefined,
	plugins: [
		tanstackRouter({ target: "react", autoCodeSplitting: true }),
		react(),
		tailwindcss(),
		VitePWA({
			injectRegister: "script-defer",
			manifest: {
				name: "DEXTA Academy",
				short_name: "DEXTA",
				start_url: "/",
				display: "standalone",
				background_color: "#f7f7f7",
				theme_color: "#171717",
				icons: [192, 512].map((size) => ({
					src: `/academy-${size}.png`,
					sizes: `${size}x${size}`,
					type: "image/png",
				})),
			},
			workbox: {
				globPatterns: [
					"index.html",
					"assets/*.{js,css,woff2}",
					"academy-*.png",
					"favicon.svg",
					"theme.js",
				],
				navigateFallback: "index.html",
				navigateFallbackDenylist: [/^\/(api|health)(\/|$)/],
				cleanupOutdatedCaches: true,
				skipWaiting: false,
			},
		}),
		...(upload
			? [
					sentryVitePlugin({
						release: { name: process.env.VITE_SENTRY_RELEASE },
						telemetry: false,
						sourcemaps: { filesToDeleteAfterUpload: "./dist/**/*.map" },
					}),
				]
			: []),
	],
	build: { sourcemap: upload ? "hidden" : false },
	resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
