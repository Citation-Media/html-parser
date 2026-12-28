---
description: Streaming HTML parser for Cloudflare Workers, published as @citation-media/html-parser.
citation:
  repository_kind: single
  customer: internal
---

# Agent Instructions

This repository maintains `@citation-media/html-parser`. Keep the public repository and package self-contained. Parsing, decoding, Markdown, HTML rewriting, extraction and AST traversal belong in Blood.

## Runtime

- `pkg/htmlparser`, `pkg/htmltokens` and `pkg/htmlwalk` are native Blood packages. The root workspace pins the compiler and `package.lock` pins Blood's HTML package.
- Keep host-specific FFI in `wasm/`. The released module must instantiate with zero imports. `src/` holds the ESM adapter, loaders and public declarations. There are no runtime npm dependencies.
- Preserve link kinds, counts, filters, the distinction between missing (`null`) and empty (`""`) alt text, cleaning options and the AST wire format. Keep structural recovery opt-in. A breaking change needs a major version, or a minor version before 1.0.

## Checks

- `npm ci` installs build tools and builds `dist/`. Rebuild with `npm run build` after editing Blood or the adapter.
- `npm run check` runs Blood checks, Ultracite and TypeScript. `npm run fix` applies lint and format fixes.
- `npm test` runs all Vitest tests in workerd and Node. `npm run test:blood` runs the Blood suite on both engines.
- `npm run release:prepare` rebuilds, runs the checks, verifies Git consumers and installs the npm archive into an isolated consumer. Publish only tested artifacts from `release/`.

## Documentation and releases

- Update `README.md` and the relevant `docs/` guides with every public API change.
- Update `CHANGELOG.md`, `package.json`, `package-lock.json` and the three public Blood manifests together. After a release is authorized, pushing its matching `v*` tag triggers `.github/workflows/release.yml` to publish to npm with provenance and create the GitHub release.
