import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll } from "vitest";

/**
 * Integration test setup.
 *
 * Migrations are supplied by the Vitest config as a test-only binding and
 * applied with the official D1 migration helper. Each test file gets isolated
 * storage from the Cloudflare Vitest plugin.
 */

type Migration = { name: string; queries: string[] };

const migrations = (env as unknown as { TEST_MIGRATIONS: Migration[] })
  .TEST_MIGRATIONS;

beforeAll(async () => {
  await applyD1Migrations(env.DB, migrations);
});

export { env };
