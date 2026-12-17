# Build and CI version register

Partial register reviewed 2026-12-17 for P1-E01-T03 and P1-E05-T03. Full dependency compatibility and reviewer approval remain open under D-02.

| Component                 | Version               | Immutable reference                                                     |
| ------------------------- | --------------------- | ----------------------------------------------------------------------- |
| Node LTS                  | 26.15.0 bookworm-slim | sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f |
| Bun                       | 1.3.14 debian         | sha256:9dba1a1b43ce28c9d7931bfc4eb00feb63b0114720a0277a8f939ae4dfc9db6f |
| actions/checkout          | v7.0.1                | 3d3c42e5aac5ba805825da76410c181273ba90b1                                |
| actions/setup-node        | v7.2.0                | 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce                                |
| oven-sh/setup-bun         | v2.2.0                | 0c5077e51419868618aeaa5fe8019c62421857d6                                |
| actions/upload-artifact   | v7.0.2                | cf430e030ddbb5b0abf93d22962f4752f3646cd9                                |
| aquasecurity/trivy-action | v0.36.0               | ed142fd0673e97e23eac54620cfb913e5ce36c25                                |
| Trivy CLI                 | v0.77.0               | Release tag supplied to the action                                      |

Checked the Node release index, registry manifests for library/node and oven/bun, and upstream GitHub release tags and commits. Recheck these together when updating Dockerfile, packageManager and the workflow. Local Windows checks used Node 22.17.0, Bun 1.3.14, Docker 29.9.3 and Compose 5.7.0. The Linux container builds used the pinned images above.

The root pins TypeScript 5.9.3 for openapi-typescript 7.13.0. Generation failed with TypeScript 7 because the generator uses the TypeScript 5 compiler factory API. The web and API retain separate compiler versions (7.0.2 and 6.0.3). The single root bun.lock records workspace resolutions. Local checks used Biome 2.6.11 and Lefthook 2.3.3.

The development-only @oasdiff/oasdiff 1.46.0 CLI compares published OpenAPI contracts by compatibility instead of raw JSON equality. The root lockfile pins platform binaries. External reference resolution is disabled during comparison. Recheck the error-level rules and platform packages on upgrades.

Pending verification includes the full workspace dependency inventory, exact pins for scaffold dependencies, Better Auth and WebSocket compatibility, provider SDK choices, and a GitHub-hosted PR run.
