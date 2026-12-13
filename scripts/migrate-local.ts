/**
 * Apply D1 migrations to the Studio local database.
 *
 * `cf d1 migrations apply` requires a database ID. Local development uses a
 * stable placeholder UUID unless `BLOG_STUDIO_D1_ID` is set. Production and
 * Preview migrations must be applied by an operator against the real IDs.
 */

import { spawn } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const databaseId =
  process.env["BLOG_STUDIO_D1_ID"] ?? "00000000-0000-4000-8000-000000000000";

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

const child = spawn(
  pnpm,
  [
    "exec",
    "cf",
    "d1",
    "migrations",
    "apply",
    databaseId,
    "--local",
    "--dir",
    "migrations",
  ],
  {
    cwd: path.join(repositoryRoot, "apps/studio"),
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
  },
);

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exitCode = code ?? 1;
});
