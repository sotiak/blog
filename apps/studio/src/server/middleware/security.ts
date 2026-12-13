import type { MiddlewareHandler } from "hono";
import { readConfig } from "../env";
import { forbidden } from "../lib/errors";

/**
 * Request hardening for the Studio API.
 *
 * - Rejects unknown Host headers so alternative hostnames and Preview URLs
 *   cannot be used to bypass the intended deployment surface.
 * - Requires a same-origin `Origin` header on mutating requests (CSRF).
 * - Disables caching for every API response because drafts are private.
 */

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const previewHostPattern =
  /^(?:[a-z0-9-]+-)?blog-studio\.[a-z0-9-]+\.workers\.dev$/i;

const isLoopback = (hostname: string): boolean =>
  hostname === "localhost" ||
  hostname === "127.0.0.1" ||
  hostname === "[::1]" ||
  hostname === "::1";

/** Returns whether the Host header is allowed for this deployment. */
export const isAllowedHost = (
  host: string,
  input: {
    environment: "development" | "preview" | "production";
    allowedHosts: readonly string[];
  },
): boolean => {
  const hostname = host.split(":")[0]?.toLowerCase() ?? "";

  if (
    input.allowedHosts.some((allowed) => allowed.toLowerCase() === hostname)
  ) {
    return true;
  }

  if (input.environment === "development" && isLoopback(hostname)) {
    return true;
  }

  // Cloudflare Workers Builds Preview URLs for the Studio Worker. These are
  // additionally protected by a Cloudflare Access application; the Worker
  // still validates the host so an unrelated workers.dev deployment cannot
  // front the API.
  if (
    (input.environment === "preview" || input.environment === "production") &&
    previewHostPattern.test(hostname)
  ) {
    return true;
  }

  return false;
};

export const createSecurityMiddleware = (): MiddlewareHandler<{
  Bindings: Env;
}> => {
  return async (context, next) => {
    const config = readConfig(context.env);
    const url = new URL(context.req.url);

    if (
      !isAllowedHost(url.host, {
        environment: config.environment,
        allowedHosts: config.allowedHosts,
      })
    ) {
      throw forbidden("Host not allowed.");
    }

    if (MUTATING_METHODS.has(context.req.method)) {
      const origin = context.req.header("Origin");
      if (!origin) {
        throw forbidden("Origin header is required.");
      }

      let originHost: string;
      try {
        originHost = new URL(origin).host;
      } catch {
        throw forbidden("Invalid Origin header.");
      }

      if (originHost !== url.host) {
        throw forbidden("Cross-origin request rejected.");
      }

      const site = context.req.header("Sec-Fetch-Site");
      if (site && site !== "same-origin" && site !== "none") {
        throw forbidden("Cross-site request rejected.");
      }
    }

    context.header("Cache-Control", "no-store");
    context.header("X-Content-Type-Options", "nosniff");
    context.header("Referrer-Policy", "no-referrer");
    context.header("X-Frame-Options", "DENY");

    await next();
  };
};
