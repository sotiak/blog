import { bindings, defineConfig } from "cf/config";

/**
 * Studio Worker configuration.
 *
 * The repository uses Cloudflare's `cf` CLI instead of Wrangler.
 * `cloudflare.config.ts` is the single source of truth for the Worker:
 * entrypoint, static assets and bindings.
 *
 * Studio is deployed independently from the public Web Worker and must never
 * receive the public site's KV namespace or any production Web credentials.
 */
export default defineConfig(({ isPreview, mode }) => {
  // `cf dev` uses "development"; `cf build` for a deployable Worker uses
  // "production"; Preview builds set `isPreview`.
  const environment = isPreview
    ? "preview"
    : mode === "production"
      ? "production"
      : "development";

  const productionHostnames = "studio.736b.moe";

  // D1 bindings must carry a database id for `cf d1 migrations apply`. The
  // fallback keeps local development working; production and Preview deploys
  // must provide the real ids through the Workers Builds environment.
  const d1Id = isPreview
    ? (process.env["BLOG_STUDIO_PREVIEW_D1_ID"] ??
      "00000000-0000-4000-8000-000000000001")
    : (process.env["BLOG_STUDIO_D1_ID"] ??
      "00000000-0000-4000-8000-000000000000");

  return {
    worker: {
      name: "blog-studio",
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "./src/server/index.ts",
      domains: ["studio.736b.moe"],
      // Serve the SPA for non-API routes, and always run the Worker for
      // /api/* so static assets never shadow the API.
      assets: {
        htmlHandling: "auto-trailing-slash",
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*"],
      },
      observability: {
        enabled: true,
        logs: {
          headSamplingRate: 1,
        },
        traces: {
          enabled: true,
          headSamplingRate: 0.01,
        },
      },
      env: {
        // D1 stores drafts, assets metadata, publication intents and
        // publications. Preview builds get a dedicated test database so they
        // can never read or mutate production drafts (spec §9.4).
        DB: bindings.d1({
          id: d1Id,
          name: isPreview ? "blog-studio-preview" : "blog-studio",
        }),
        // Private R2 bucket for unpublished images and approved snapshots.
        // Preview builds use a separate test bucket.
        ASSETS: bindings.r2({
          name: isPreview
            ? "blog-studio-private-preview"
            : "blog-studio-private",
        }),
        // Cloudflare Access application configuration. Secrets are set with
        // `cf secrets put` and are never committed.
        ACCESS_TEAM_DOMAIN: bindings.secret(),
        ACCESS_AUD: bindings.secret(),
        // GitHub App credentials. Installation tokens are minted in the
        // Worker and never exposed to the browser.
        GITHUB_APP_ID: bindings.secret(),
        GITHUB_APP_PRIVATE_KEY: bindings.secret(),
        GITHUB_INSTALLATION_ID: bindings.secret(),
        GITHUB_REPOSITORY: bindings.text("sotiak/blog"),
        // Runtime environment discriminator. Only "production" permits real
        // GitHub writes, and only "development" enables the local-only auth
        // bypass used by Playwright tests.
        STUDIO_ENVIRONMENT: bindings.text(environment),
        STUDIO_DEV_AUTH: bindings.text(
          environment === "development" ? "true" : "false",
        ),
        // GitHub writes are disabled outside production. Preview builds must
        // also be provisioned without the real GitHub App secrets (spec §9.4);
        // this flag is defense in depth.
        STUDIO_GITHUB_WRITES: bindings.text(
          environment === "preview" ? "false" : "true",
        ),
        // Additional hostnames accepted by the API host allowlist.
        ALLOWED_HOSTS: bindings.text(productionHostnames),
      },
    },
  };
});
