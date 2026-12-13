import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import type { StudioConfig } from "../../../src/server/env";
import {
  createAccessVerifier,
  getAccessToken,
} from "../../../src/server/services/access";

const teamDomain = "team.cloudflareaccess.com";
const audience = "test-audience";

const config: StudioConfig = {
  environment: "production",
  devAuthEnabled: false,
  allowedHosts: ["studio.example.com"],
  access: { teamDomain, audience },
  github: null,
  githubRepository: "sotiak/blog",
  baseBranch: "master",
  githubWritesEnabled: true,
};

const createKeys = async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  const verifier = createAccessVerifier({
    getJwks: () => createLocalJWKSet({ keys: [jwk] }),
  });

  return { privateKey, verifier };
};

const signToken = async (
  privateKey: CryptoKey,
  overrides: {
    issuer?: string;
    audience?: string;
    expiresIn?: string | null;
    subject?: string | null;
  } = {},
): Promise<string> => {
  let jwt = new SignJWT({ email: "user@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(overrides.issuer ?? `https://${teamDomain}`)
    .setAudience(overrides.audience ?? audience)
    .setIssuedAt();

  if (overrides.subject !== null) {
    jwt = jwt.setSubject(overrides.subject ?? "user-1");
  }

  if (overrides.expiresIn !== null) {
    jwt = jwt.setExpirationTime(overrides.expiresIn ?? "5m");
  }

  return jwt.sign(privateKey);
};

const requestWithToken = (token?: string, cookie?: string): Request => {
  const headers = new Headers();
  if (token) headers.set("Cf-Access-Jwt-Assertion", token);
  if (cookie) headers.set("Cookie", cookie);
  return new Request("https://studio.example.com/api/drafts", { headers });
};

describe("Cloudflare Access verification", () => {
  it("accepts a valid Access JWT and returns the actor", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey);

    const actor = await verifier(requestWithToken(token), config);
    expect(actor).toEqual({ id: "user-1", email: "user@example.com" });
  });

  it("accepts the Access cookie as a fallback", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey);
    const actor = await verifier(
      requestWithToken(undefined, `CF_Authorization=${token}`),
      config,
    );
    expect(actor.id).toBe("user-1");
  });

  it("rejects a missing token", async () => {
    const { verifier } = await createKeys();
    await expect(verifier(requestWithToken(), config)).rejects.toThrow(
      "Cloudflare Access token is missing.",
    );
  });

  it("rejects a token signed by another key", async () => {
    const { verifier } = await createKeys();
    const otherKeys = await generateKeyPair("RS256");
    const token = await signToken(otherKeys.privateKey);

    await expect(verifier(requestWithToken(token), config)).rejects.toThrow(
      "Cloudflare Access token is invalid.",
    );
  });

  it("rejects a wrong issuer", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey, {
      issuer: "https://evil.cloudflareaccess.com",
    });

    await expect(verifier(requestWithToken(token), config)).rejects.toThrow(
      "Cloudflare Access token is invalid.",
    );
  });

  it("rejects a wrong audience", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey, { audience: "other-audience" });

    await expect(verifier(requestWithToken(token), config)).rejects.toThrow(
      "Cloudflare Access token is invalid.",
    );
  });

  it("rejects an expired token", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey, { expiresIn: "-1m" });

    await expect(verifier(requestWithToken(token), config)).rejects.toThrow(
      "Cloudflare Access token is invalid.",
    );
  });

  it("requires an explicit expiry claim", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey, { expiresIn: null });

    await expect(verifier(requestWithToken(token), config)).rejects.toThrow(
      "Cloudflare Access token is missing an expiry.",
    );
  });

  it("requires a subject claim", async () => {
    const { privateKey, verifier } = await createKeys();
    const token = await signToken(privateKey, { subject: null });

    await expect(verifier(requestWithToken(token), config)).rejects.toThrow(
      "Cloudflare Access token is missing a subject.",
    );
  });

  it("fails closed when Access is not configured", async () => {
    const { verifier } = await createKeys();
    await expect(
      verifier(requestWithToken("token"), {
        ...config,
        access: { teamDomain: null, audience: null },
      }),
    ).rejects.toThrow("Cloudflare Access is not configured.");
  });
});

describe("getAccessToken", () => {
  it("prefers the header", () => {
    expect(
      getAccessToken(
        new Request("https://example.com", {
          headers: {
            "Cf-Access-Jwt-Assertion": "header-token",
            Cookie: "CF_Authorization=cookie-token; other=1",
          },
        }),
      ),
    ).toBe("header-token");
  });

  it("parses the cookie when the header is absent", () => {
    expect(
      getAccessToken(
        new Request("https://example.com", {
          headers: { Cookie: "other=1; CF_Authorization=cookie-token" },
        }),
      ),
    ).toBe("cookie-token");
  });

  it("returns null without credentials", () => {
    expect(getAccessToken(new Request("https://example.com"))).toBeNull();
  });
});
