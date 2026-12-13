import { defineConfig, devices } from "@playwright/test";

/**
 * Studio E2E configuration.
 *
 * Runs against `cf dev`, which executes the Studio Worker and SPA in the
 * Workers runtime with local D1/R2. Migrations are applied before the server
 * starts. Tests never touch a real GitHub App: the dev environment has no
 * GitHub credentials, so publication actions must fail safely.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "on-first-retry",
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? {
          launchOptions: {
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
            args: ["--no-sandbox"],
          },
        }
      : {}),
  },
  webServer: {
    command: "node tests/e2e/serve.mjs",
    url: "http://127.0.0.1:5173/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // `cf dev` spawns workerd/Vite children; make sure Playwright tears the
    // whole tree down even in constrained local environments.
    gracefulShutdown: { signal: "SIGTERM", timeout: 3_000 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
