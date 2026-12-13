import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * Integration tests that run inside the Workers runtime with local Miniflare
 * instances of D1 and R2 defined by `cloudflare.config.ts`.
 *
 * D1 migrations are read at config time and exposed as a test-only binding so
 * the setup file can apply them inside the Worker runtime.
 */
const migrations = await readD1Migrations("./migrations");

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          // Test-only credential placeholders; the fake GitHub client ignores
          // them, but the runtime requires the bindings to be present.
          GITHUB_APP_ID: "test-app",
          GITHUB_APP_PRIVATE_KEY: "test-key",
          GITHUB_INSTALLATION_ID: "test-installation",
          ACCESS_TEAM_DOMAIN: "test.cloudflareaccess.com",
          ACCESS_AUD: "test-audience",
        },
      },
    }),
  ],
  test: {
    name: "studio-integration",
    include: ["tests/integration/**/*.test.ts"],
    setupFiles: ["./tests/integration/setup.ts"],
    passWithNoTests: true,
  },
});
