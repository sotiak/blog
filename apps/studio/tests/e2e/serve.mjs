/**
 * Web server wrapper for Studio E2E tests.
 *
 * Applies local D1 migrations, then starts `cf dev`. Running the server from a
 * wrapper lets us tear down the whole `cf dev` process group when Playwright
 * shuts the webServer down, so test runs exit cleanly.
 */

import { spawn } from "node:child_process";
import { once } from "node:events";

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

const run = (args) =>
  spawn(pnpm, args, {
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
  });

const migrate = run(["run", "db:migrate:local"]);
const [migrateCode] = await once(migrate, "exit");
if (migrateCode !== 0) {
  process.exit(migrateCode ?? 1);
}

const server = run(["exec", "cf", "dev"]);
server.on("exit", (code) => process.exit(code ?? 0));

const shutdown = () => {
  try {
    if (process.platform === "win32") {
      server.kill("SIGKILL");
    } else {
      // Negative PID targets the process group so workerd/Vite stop too.
      process.kill(-server.pid, "SIGKILL");
    }
  } catch {
    // Already gone.
  }
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
