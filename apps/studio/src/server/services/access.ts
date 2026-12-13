import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";
import type { StudioConfig } from "../env";
import { unauthorized } from "../lib/errors";

/**
 * Cloudflare Access JWT verification (spec §17).
 *
 * The Worker independently verifies the Access JWT instead of trusting the
 * edge: signature (remote JWKS), issuer, audience and expiry are all checked.
 * The development auth bypass only exists when cloudflare.config.ts resolves
 * the environment to `development` and STUDIO_DEV_AUTH is enabled.
 */

export type AuthenticatedActor = {
  id: string;
  email: string | null;
};

export type AccessVerifier = (
  request: Request,
  config: StudioConfig,
) => Promise<AuthenticatedActor>;

const tokenFromCookie = (cookieHeader: string | null): string | null => {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "CF_Authorization") {
      return rest.join("=") || null;
    }
  }

  return null;
};

/** Extracts the Access JWT from the standard header or cookie. */
export const getAccessToken = (request: Request): string | null => {
  const header = request.headers.get("Cf-Access-Jwt-Assertion");
  if (header && header.trim().length > 0) {
    return header.trim();
  }

  return tokenFromCookie(request.headers.get("Cookie"));
};

const jwksByTeamDomain = new Map<
  string,
  ReturnType<typeof createRemoteJWKSet>
>();

const getRemoteJwks = (teamDomain: string) => {
  const cached = jwksByTeamDomain.get(teamDomain);
  if (cached) return cached;

  const jwks = createRemoteJWKSet(
    new URL(`https://${teamDomain}/cdn-cgi/access/certs`),
  );
  jwksByTeamDomain.set(teamDomain, jwks);
  return jwks;
};

const toActor = (payload: JWTPayload): AuthenticatedActor => {
  const subject = payload.sub;
  if (typeof subject !== "string" || subject.length === 0) {
    throw unauthorized("Cloudflare Access token is missing a subject.");
  }

  const email =
    typeof payload["email"] === "string"
      ? payload["email"]
      : typeof payload["identity"] === "object" &&
          payload["identity"] !== null &&
          typeof (payload["identity"] as Record<string, unknown>)["email"] ===
            "string"
        ? ((payload["identity"] as Record<string, unknown>)["email"] as string)
        : null;

  return { id: subject, email };
};

export type AccessVerifierOptions = {
  /** Injectable key resolver for tests. */
  getJwks?: (teamDomain: string) => JWTVerifyGetKey;
};

/** Default Access verifier backed by the Access JWKS endpoint. */
export const createAccessVerifier = (
  options: AccessVerifierOptions = {},
): AccessVerifier => {
  const getJwks = options.getJwks ?? getRemoteJwks;

  return async (request, config) => {
    const { teamDomain, audience } = config.access;
    if (!teamDomain || !audience) {
      throw unauthorized("Cloudflare Access is not configured.");
    }

    const token = getAccessToken(request);
    if (!token) {
      throw unauthorized("Cloudflare Access token is missing.");
    }

    try {
      const { payload } = await jwtVerify(token, getJwks(teamDomain), {
        issuer: `https://${teamDomain}`,
        audience,
        algorithms: ["RS256"],
        clockTolerance: 10,
      });

      // Require an explicit expiry: Access tokens always carry one, and the
      // spec requires expiry validation rather than optional validation.
      if (typeof payload.exp !== "number") {
        throw unauthorized("Cloudflare Access token is missing an expiry.");
      }

      return toActor(payload);
    } catch (error) {
      if (error instanceof Error && error.name === "AppError") {
        throw error;
      }
      throw unauthorized("Cloudflare Access token is invalid.");
    }
  };
};
