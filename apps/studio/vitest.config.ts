import { defineConfig } from "vitest/config";

/**
 * Unit tests for Studio.
 *
 * Kept separate from `vite.config.ts` on purpose: loading the Cloudflare Vite
 * plugin inside Vitest's SSR environment fails, and unit tests only need plain
 * Node. Integration tests that exercise D1/R2/the Worker runtime use
 * `vitest.workers.config.ts`.
 */
export default defineConfig({
  test: {
    name: "studio-unit",
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["src/**/*.integration.test.ts"],
  },
});
