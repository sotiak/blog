import type { MiddlewareHandler } from "hono";
import { readConfig } from "../env";
import { forbidden, unauthorized } from "../lib/errors";
import {
  createAccessVerifier,
  type AccessVerifier,
  type AuthenticatedActor,
} from "../services/access";

/**
 * Authentication middleware.
 *
 * All `/api/*` routes are authenticated. The verifier is injectable so unit
 * tests can authenticate without Cloudflare Access.
 */

export type AuthVariables = {
  actor: AuthenticatedActor;
};

export const createAuthMiddleware = (
  verifier: AccessVerifier = createAccessVerifier(),
): MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> => {
  return async (context, next) => {
    const config = readConfig(context.env);

    if (config.devAuthEnabled) {
      context.set("actor", { id: "dev-user", email: "dev@localhost" });
      await next();
      return;
    }

    try {
      const actor = await verifier(context.req.raw, config);
      context.set("actor", actor);
    } catch (error) {
      if (error instanceof Error && error.name === "AppError") {
        throw unauthorized(error.message);
      }
      throw forbidden("Authentication failed.");
    }

    await next();
  };
};
