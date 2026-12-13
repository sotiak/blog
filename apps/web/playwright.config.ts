import { defineConfig, devices } from "@playwright/test";

/**
 * Web E2E configuration.
 *
 * CI installs Playwright's Chromium with system dependencies. Local Nix
 * environments can point at a Nix-provided Chromium through
 * `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4321",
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
    command: "pnpm astro dev --host 127.0.0.1",
    url: "http://127.0.0.1:4321",
    reuseExistingServer: !process.env.CI,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
