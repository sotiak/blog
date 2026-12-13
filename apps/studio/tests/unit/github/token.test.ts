import { jwtVerify } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  HEAD_SHA,
  TEST_APP_ID,
  TEST_INSTALLATION_ID,
  TEST_TOKEN,
  TOKEN_URL,
  bearerToken,
  captureGitHubError,
  createFakeFetch,
  createTestCredentials,
  generateTestKeyPair,
  headerValue,
  isTokenRequest,
  jsonResponse,
  mintedTokenResponse,
  repositoryApiPath,
  withTokenRoute,
  type TestKeyPair,
} from "./fixtures";

const branchHeadResponse = (): Response =>
  jsonResponse({ object: { sha: HEAD_SHA }, ref: "refs/heads/master" });

let keys: TestKeyPair;
let credentials: GitHubAppCredentials;

beforeAll(async () => {
  keys = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

describe("installation token provider", () => {
  it("mints a token from a verifiable RS256 App JWT", async () => {
    const beforeSeconds = Math.floor(Date.now() / 1000);
    const fake = createFakeFetch(withTokenRoute(branchHeadResponse));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.getBranchHead("master")).resolves.toBe(HEAD_SHA);

    expect(fake.calls).toHaveLength(2);
    const tokenCall = fake.calls[0];
    expect(tokenCall.url).toBe(TOKEN_URL);
    expect(tokenCall.method).toBe("POST");

    const jwt = bearerToken(tokenCall);
    expect(typeof jwt).toBe("string");
    if (!jwt) throw new Error("Expected a bearer JWT on the token request.");

    const { payload, protectedHeader } = await jwtVerify(jwt, keys.publicKey, {
      issuer: TEST_APP_ID,
    });
    expect(protectedHeader.alg).toBe("RS256");
    expect(payload.iss).toBe(TEST_APP_ID);

    const issuedAt = payload.iat ?? 0;
    const expiresAt = payload.exp ?? 0;
    // iat is backdated by 60s and exp is 9 minutes after "now".
    expect(issuedAt).toBeGreaterThanOrEqual(beforeSeconds - 62);
    expect(issuedAt).toBeLessThanOrEqual(beforeSeconds - 58);
    expect(expiresAt - issuedAt).toBe(10 * 60);

    expect(headerValue(tokenCall, "accept")).toBe(
      "application/vnd.github+json",
    );
    expect(headerValue(tokenCall, "x-github-api-version")).toBe("2022-11-28");
    expect(headerValue(tokenCall, "user-agent")).toBeTruthy();
    expect(tokenCall.url).toContain(TEST_INSTALLATION_ID);
  });

  it("uses the installation token, not the App JWT, for repository requests", async () => {
    const fake = createFakeFetch(withTokenRoute(branchHeadResponse));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.getBranchHead("master");

    const branchCall = fake.calls.find((call) => !isTokenRequest(call));
    expect(branchCall).toBeDefined();
    if (!branchCall) throw new Error("Expected a branch head request.");

    expect(branchCall.url).toBe(repositoryApiPath("/git/ref/heads/master"));
    expect(bearerToken(branchCall)).toBe(TEST_TOKEN);
    expect(bearerToken(branchCall)).not.toBe(bearerToken(fake.calls[0]));
  });

  it("caches the installation token across calls", async () => {
    const fake = createFakeFetch(withTokenRoute(branchHeadResponse));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.getBranchHead("master");
    await client.getBranchHead("master");

    expect(fake.calls.filter(isTokenRequest)).toHaveLength(1);
    expect(
      fake.calls.filter((call) => call.url.includes("/git/ref/heads/")),
    ).toHaveLength(2);
  });

  it("shares one in-flight token request between concurrent calls", async () => {
    const fake = createFakeFetch(withTokenRoute(branchHeadResponse));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await Promise.all([
      client.getBranchHead("master"),
      client.getBranchHead("release"),
    ]);

    expect(fake.calls.filter(isTokenRequest)).toHaveLength(1);
  });

  it("refreshes the token shortly before it expires", async () => {
    const start = new Date("2026-01-01T00:00:00Z").getTime();
    vi.useFakeTimers({ now: start });
    try {
      const mintedTokens: string[] = [];
      const fake = createFakeFetch((call) => {
        if (isTokenRequest(call)) {
          const token = `ghs_token${mintedTokens.length + 1}`;
          mintedTokens.push(token);
          return mintedTokenResponse({
            token,
            expiresAtMs: Date.now() + 60 * 60 * 1000,
          });
        }

        return branchHeadResponse();
      });
      const client = createGitHubClient(credentials, fake.fetchImpl);

      await client.getBranchHead("master");
      expect(mintedTokens).toHaveLength(1);

      // Advance to inside the five-minute refresh window.
      vi.setSystemTime(start + 60 * 60 * 1000 - 60 * 1000);
      await client.getBranchHead("master");

      expect(mintedTokens).toHaveLength(2);
      const repositoryCalls = fake.calls.filter(
        (call) => !isTokenRequest(call),
      );
      expect(bearerToken(repositoryCalls[0])).toBe(mintedTokens[0]);
      expect(bearerToken(repositoryCalls[1])).toBe(mintedTokens[1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reuses a cached token that is still comfortably valid", async () => {
    const fake = createFakeFetch(withTokenRoute(branchHeadResponse));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.getBranchHead("master");
    await client.getBranchHead("master");
    await client.getBranchHead("master");

    expect(fake.calls.filter(isTokenRequest)).toHaveLength(1);
  });
});

describe("token error handling", () => {
  it("maps token failures without leaking the private key", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(
        { message: `Bad credentials for key ${credentials.privateKeyPem}` },
        401,
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getBranchHead("master"));

    expect(error.status).toBe(401);
    expect(error.code).toBe("unauthorized");
    expect(error.retryable).toBe(false);
    expect(error.message).toContain("Bad credentials");
    expect(error.message).not.toContain("PRIVATE KEY");
    expect(error.message).not.toContain("MII");
    expect(error.message).not.toContain(credentials.privateKeyPem);
  });

  it("maps network failures to a retryable error without leaking the JWT", async () => {
    const jwtShape = "eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiIxMjM0NTYifQ.c2lnbmF0dXJl";
    const fake = createFakeFetch(() => {
      throw new TypeError(
        `socket hang up while sending Authorization: Bearer ${jwtShape}`,
      );
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getBranchHead("master"));

    expect(error.code).toBe("network_error");
    expect(error.retryable).toBe(true);
    expect(error.message).toContain("socket hang up");
    expect(error.message).not.toContain(jwtShape);
    expect(error.message).not.toContain("eyJ");
  });
});
