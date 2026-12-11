# ADR 0001: Monorepo and tooling

- Status: Accepted
- Date: 2026-12-11

## Context

One repository holds the web app, the API, shared schemas, task content and, from Phase 4, a Python service. One person maintains it, so the tooling should be small and need little upkeep.

## Decision

- **pnpm workspaces without Turborepo or Nx.** With a handful of packages, `pnpm -r` is fast enough. Reconsider if builds become slow.
- **One version catalog** in `pnpm-workspace.yaml`. pnpm's one-day release-age check stays on: when a version is too new, pin the previous release instead of adding an exemption.
- **Internal packages export TypeScript source** (`"exports": "./src/index.ts"`) and have no build step. Their users compile them: Next.js through `transpilePackages`, the API through esbuild, tests through Vitest.
- **TypeScript only type-checks** (`noEmit`, `moduleResolution: "Bundler"`, strict options in `tsconfig.base.json`). TypeScript is pinned to 6.0 because typescript-eslint 8.75 supports versions below 6.1.
- **The API is bundled with esbuild** into one CommonJS file, so its runtime needs no `node_modules`. MongoDB's optional native extras are left out of the bundle; they are not used.
- **Checks:** ESLint (strict, type-checked) with Prettier for formatting; Vitest for unit tests, Playwright for end-to-end tests, pytest for the ML service once it exists.

## Consequences

- No `dist/` to build or keep in sync for internal packages. A package that ever has to be published or used outside these bundlers needs its own build step first.
- Upgrade TypeScript once typescript-eslint supports the newer version.
- An import that only works in a bundler (for example, an extensionless path) is fine everywhere in this repository, because every runtime path goes through a bundler or `tsx`.
