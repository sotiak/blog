## Tech Stack

**Core**

- Astro 7: Frontend, small APIs, build system
- TypeScript 6
- Tailwind CSS: UI

**Development**

- pnpm: Package management
- eslint: Global linter
- textlint: Linter for Markdown contents
- Prettier: Global formatter

**Deploy**

- Cloudflare `cf` CLI

## Code Style

### Function Definition

- Prefer arrow functions over `function` declarations.
  - **Exceptions:** use `function` only when hoisting, dynamic `this`, or TypeScript overloading is required.
- Keep usage consistent across the codebase.

## Testing

- Colocate unit tests with the module under test: `foo.ts` → `foo.test.ts`.
- Place integration tests next to the feature they exercise and suffix them `.integration.test.ts`.
- Keep shared test support (fakes, fixtures, setup) in a `testing/` directory beside the code it supports.
- Keep end-to-end tests in the app-level `e2e/` directory: they exercise the whole app, not a single module.
