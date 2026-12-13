import { Hono } from "hono";
import { readConfig } from "./env";
import { AppError } from "./lib/errors";
import { log } from "./lib/logger";
import { createAuthMiddleware } from "./middleware/auth";
import { createSecurityMiddleware } from "./middleware/security";
import { registerAssetRoutes } from "./routes/assets";
import { registerDraftRoutes } from "./routes/drafts";
import { registerPostRoutes } from "./routes/posts";
import { registerPublicationIntentRoutes } from "./routes/publication-intents";
import { registerPublicationRoutes } from "./routes/publications";
import { registerTaxonomyRoutes } from "./routes/taxonomy";
import {
  createRuntime,
  type AppDependencies,
  type StudioRuntime,
} from "./runtime";
import type { AuthenticatedActor } from "./services/access";
import { GitHubError } from "./services/github/types";

/** Hono bindings and request variables for Studio. */
export type AppVariables = {
  actor: AuthenticatedActor;
  requestId: string;
  runtime: StudioRuntime;
};

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};

export type AppType = Hono<AppEnv>;

const healthResponse = (env: Env): Response => {
  const config = readConfig(env);
  return Response.json(
    {
      status: "ok",
      environment: config.environment,
      githubConfigured: config.github !== null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};

/**
 * Builds the Studio Worker app.
 *
 * Dependencies are injectable for integration tests; production uses the
 * defaults (Cloudflare Access verifier and the GitHub App client).
 */
export const createApp = (dependencies: AppDependencies = {}): AppType => {
  const app = new Hono<AppEnv>();

  app.use("*", async (context, next) => {
    const requestId = crypto.randomUUID();
    context.set("requestId", requestId);
    await next();
    context.header("X-Request-Id", requestId);
  });

  app.use("/api/*", createSecurityMiddleware());

  // Health is intentionally unauthenticated (no private data) so external
  // availability checks do not need Access credentials.
  app.get("/api/health", (context) => healthResponse(context.env));

  app.use("/api/*", createAuthMiddleware(dependencies.verifyAccess));

  app.use("/api/*", async (context, next) => {
    context.set("runtime", createRuntime(context.env, dependencies));
    await next();
  });

  registerDraftRoutes(app);
  registerAssetRoutes(app);
  registerPublicationIntentRoutes(app);
  registerPublicationRoutes(app);
  registerPostRoutes(app);
  registerTaxonomyRoutes(app);

  app.notFound((context) => {
    if (context.req.path.startsWith("/api/")) {
      return Response.json(
        { error: "Not found.", code: "not_found" },
        { status: 404 },
      );
    }

    // Non-API requests are normally served by static assets before the
    // Worker runs; this is a fallback.
    return context.text("Not found", 404);
  });

  app.onError((error, context) => {
    const requestId = context.get("requestId") ?? "";
    const actor = context.get("actor");
    const fields = {
      requestId,
      method: context.req.method,
      path: context.req.path,
      ...(actor ? { actorId: actor.id } : {}),
    };

    if (error instanceof AppError) {
      const level =
        error.status >= 500 ? "error" : error.status === 409 ? "warn" : "info";
      log[level]("API error", {
        ...fields,
        status: error.status,
        code: error.code,
      });

      return Response.json(
        {
          error: error.message,
          code: error.code,
          ...(error.details ? { details: error.details } : {}),
        },
        { status: error.status },
      );
    }

    if (error instanceof GitHubError) {
      log.error("GitHub API error", {
        ...fields,
        status: error.status,
        code: error.code,
      });

      return Response.json(
        {
          error: "GitHub integration failed.",
          code: "github_error",
        },
        { status: 502 },
      );
    }

    log.error("Unhandled API error", {
      ...fields,
      status: 500,
      error: error instanceof Error ? error.message : "unknown error",
    });

    return Response.json(
      { error: "Internal server error.", code: "internal_error" },
      { status: 500 },
    );
  });

  return app;
};
