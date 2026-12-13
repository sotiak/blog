/**
 * Reset local Studio development data.
 *
 * Removes Miniflare's persisted D1/R2/DO state. The next `pnpm dev:studio`
 * starts from an empty database (migrations are re-applied by predev), then
 * `/studio-reset` clears the browser's IndexedDB copy of drafts.
 */

import { rm } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const stateDirectory = path.join(
  repositoryRoot,
  "apps/studio/.cloudflare/state/v3",
);

await rm(stateDirectory, { recursive: true, force: true });

console.log("Studio local D1/R2/DO state cleared.");
console.log("Next:");
console.log("  1. pnpm dev:studio");
console.log("  2. Open http://localhost:5173/studio-reset once");
console.log("     This clears the browser IndexedDB drafts for Studio.");
