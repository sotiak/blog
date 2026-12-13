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
 *
 * The Worker exposes exactly one hostname. Cloudflare Access guards that
 * hostname at the edge, and `workersDev` / `previewUrls` stay disabled so the
 * custom domain remains the only entrance. The Worker itself does not
 * authenticate requests for that reason.
 */
export default defineConfig(({ mode }) => {
  // `cf dev` uses "development"; `cf build` for a deployable Worker uses
  // "production".
  const environment = mode === "production" ? "production" : "development";

  const productionHostnames = "studio.suzukikai.to";

  // D1 bindings must carry a database id for `cf d1 migrations apply`. The
  // fallback keeps local development working; production deploys must provide
  // the real id through the deployment environment.
  const d1Id =
    process.env["BLOG_STUDIO_D1_ID"] ?? "00000000-0000-4000-8000-000000000000";

  return {
    worker: {
      name: "blog-studio",
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "./src/server/index.ts",
      domains: ["studio.suzukikai.to"],
      // The custom domain is the only entrance. Disabling both keeps
      // `*.workers.dev` and Preview URLs out of the deployment surface.
      workersDev: false,
      previewUrls: false,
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
        // publications.
        DB: bindings.d1({
          id: d1Id,
          name: "blog-studio",
        }),
        // Private R2 bucket for unpublished images and approved snapshots.
        ASSETS: bindings.r2({
          name: "blog-studio-private",
        }),
        // GitHub App credentials. Installation tokens are minted in the
        // Worker and never exposed to the browser.
        GITHUB_APP_ID: bindings.secret(),
        GITHUB_APP_PRIVATE_KEY: bindings.secret(),
        GITHUB_INSTALLATION_ID: bindings.secret(),
        GITHUB_REPOSITORY: bindings.text("sotiak/blog"),
        // Runtime environment discriminator. GitHub writes are enabled by
        // default; setting STUDIO_GITHUB_WRITES=false at deploy time turns
        // every write path off for that deployment.
        STUDIO_ENVIRONMENT: bindings.text(environment),
        STUDIO_GITHUB_WRITES: bindings.text(
          process.env["STUDIO_GITHUB_WRITES"] ?? "true",
        ),
        // Additional hostnames accepted by the API host allowlist.
        ALLOWED_HOSTS: bindings.text(productionHostnames),
      },
    },
  };
});
