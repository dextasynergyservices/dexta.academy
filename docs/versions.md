# Build and CI version register

Partial register reviewed 2026-12-17 for P1-E01-T03 and P1-E05-T03. API container pins refreshed 2026-12-21. Full dependency compatibility and reviewer approval remain open under D-02.

| Component                 | Version        | Immutable reference                                                     |
| ------------------------- | -------------- | ----------------------------------------------------------------------- |
| Node LTS                  | 26.15.1 alpine | sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 |
| Bun                       | 1.3.14 alpine  | sha256:5acc90a93e91ff07bf72aa90a7c9f0fa189765aec90b47bdbf2152d2196383c0 |
| actions/checkout          | v7.0.1         | 3d3c42e5aac5ba805825da76410c181273ba90b1                                |
| actions/setup-node        | v7.2.0         | 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce                                |
| oven-sh/setup-bun         | v2.2.0         | 0c5077e51419868618aeaa5fe8019c62421857d6                                |
| actions/upload-artifact   | v7.0.2         | cf430e030ddbb5b0abf93d22962f4752f3646cd9                                |
| aquasecurity/trivy-action | v0.36.0        | ed142fd0673e97e23eac54620cfb913e5ce36c25                                |
| Trivy CLI                 | v0.77.0        | Release tag supplied to the action                                      |

Checked the Node release index, registry manifests for library/node and oven/bun, and upstream GitHub release tags and commits. Recheck these together when updating Dockerfile, packageManager and the workflow. Local Windows checks used Node 22.17.0, Bun 1.3.14, Docker 29.9.3 and Compose 5.7.0. The Linux container builds used the pinned images above.

The API runtime omits automatic peer installation. Declare required runtime peers directly in the consuming workspace, including React DOM for email rendering. The runtime removes npm and npx and upgrades BusyBox, busybox-binsh and ssl_client to at least 1.38.0-r13. Recheck this minimum when refreshing the Node image.

The root pins TypeScript 5.9.3 for openapi-typescript 7.13.0. Generation failed with TypeScript 7 because the generator uses the TypeScript 5 compiler factory API. The web and API retain separate compiler versions (7.0.2 and 6.0.3). The single root bun.lock records workspace resolutions. Local checks used Biome 2.6.11 and Lefthook 2.3.3.

The development-only @oasdiff/oasdiff 1.46.0 CLI compares published OpenAPI contracts by compatibility instead of raw JSON equality. The root lockfile pins platform binaries. External reference resolution is disabled during comparison. Recheck the error-level rules and platform packages on upgrades.

Pending verification includes the full workspace dependency inventory, exact pins for scaffold dependencies, WebSocket compatibility, live provider integration, and a GitHub-hosted PR run.

## Phase 2 local compatibility

Better Auth, its CLI and Drizzle adapter use 1.7.30. Nest forwards allowlisted requests to the Fetch handler and preserves multiple cookies. Better Auth owns the generated identity tables and TOTP plugin. The isolated tests use @better-auth/utils 0.5.2. PostgreSQL uses pg and @types/pg 8.23.1, Drizzle ORM 0.45.4 and Drizzle Kit 0.31.11.

The R2 client and presigner use AWS SDK 3.1192.0. The offline inspection helper uses file-type 22.3.0. Mail uses Resend 6.48.0, React Email components 1.0.12 and render 2.3.2. The web Turnstile widget uses @marsidev/react-turnstile 1.7.0. See the workspace manifests and bun.lock for resolution details.

The root Bun override pins domutils 4.1.0 for CVE-2026-145164 and CVE-2026-145165. React Email brings in htmlparser2 8.0.2 and 10.1.0, both of which request domutils 3.x. Recheck email rendering and the production image when updating either path. Remove the override once both resolve a patched version independently.

## Frontend execution revision

The existing web preset is shadcn base-nova with Base UI, neutral tokens, CSS variables and Lucide icons. The local browser harness uses Playwright 1.66.0 with Chromium and Vite 8.4.4. Preview-only role fixtures use a separate test cache. Verify Safari, Firefox and installed mobile behavior manually before the release gate.

Only public configuration belongs under VITE_. The web client may receive its API origin, public Turnstile site key, monitoring DSN and release metadata. Database URLs, auth secrets, R2 and Resend credentials and private monitoring tokens stay outside the client bundle.

## Phase 7 pin review

On 29 December 2026 the two application manifests replaced 28 version ranges with the exact existing Bun resolutions. The initial pin pass preserved all 1,467 lockfile package entries. A separate development dependency scan found eight high-severity advisories under the unused Nest Mau 0.2.9 CLI. Removing it eliminated the affected tmp 0.0.33 and undici 6.20.1 paths. The repeat scan including development dependencies reported zero high or critical findings. The six manifests use exact external dependency and development dependency versions and retain workspace references for internal packages. Both Docker base images have digest pins and all eight action references have full commit pins.

| Workspace | Direct versions pinned in this pass                                                                                                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API       | Nest common, core, platform-express and testing 12.7.2, CLI 12.0.15, schematics 12.0.17, reflect-metadata 0.2.2, rxjs 7.8.2, @types/express 5.0.6, Vitest and coverage-v8 4.1.12, source-map-support 0.5.21, TypeScript 6.0.3, Vite 8.4.4           |
| Web       | Base UI 1.9.0, class-variance-authority 0.7.1, cn 0.5.2, next-themes 0.4.6, React and React DOM 19.3.1, shadcn 4.24.1, tw-animate-css 1.5.0, @types/react 19.3.4, @types/react-dom 19.3.0, @vitejs/plugin-react 6.3.1, TypeScript 7.0.2, Vite 8.4.4 |

## P5-E03 local chat dependencies

Pinned on 2026-12-22 in apps/api with the root Bun lockfile. @nestjs/websockets and @nestjs/platform-ws 12.7.2 match the resolved Nest core. ws 8.23.4 handles server frames with @types/ws 8.18.2 for development. The browser uses its native WebSocket. See [protocol v1](api/events.md) and ADR-010. Check the production proxy and WSS session configuration before promotion.

## Certificate generation

The API pins PDFKit 0.21.0 and development declarations @types/pdfkit 0.17.7. The lead approved embedding [Noto Sans Regular](https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSans) with the bundled SIL Open Font License. Keep apps/api/fonts/LICENSE with the font in the API image. Test glyph checks and extraction when updating the renderer because coverage validation uses the embedded font face exposed by this PDFKit version.
