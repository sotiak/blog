import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { AccessVerifier } from "../../src/server/services/access";
import { apiRequest, createTestApp, json } from "./fakes/app";
import { FakeGitHubClient } from "./fakes/github";

const workerEnv = env as unknown as Env;

const productionEnv = (overrides: Record<string, string> = {}): Env =>
  ({
    ...workerEnv,
    STUDIO_ENVIRONMENT: "production",
    STUDIO_DEV_AUTH: "false",
    STUDIO_GITHUB_WRITES: "true",
    ALLOWED_HOSTS: "localhost",
    ...overrides,
  }) as unknown as Env;

const authenticated = (): AccessVerifier => async () => ({
  id: "user-1",
  email: "user@example.com",
});

describe("API security", () => {
  it("rejects mutating requests without a same-origin Origin header", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const missingOrigin = await app.request(
      "http://localhost/api/drafts",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "x", slug: "x" }),
      },
      workerEnv,
    );
    expect(missingOrigin.status).toBe(403);

    const crossOrigin = await app.request(
      "http://localhost/api/drafts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ title: "x", slug: "x" }),
      },
      workerEnv,
    );
    expect(crossOrigin.status).toBe(403);

    const crossSite = await app.request(
      "http://localhost/api/drafts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ title: "x", slug: "x" }),
      },
      workerEnv,
    );
    expect(crossSite.status).toBe(403);
  });

  it("rejects requests with an unknown Host header", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const response = await app.request(
      "https://evil.example/api/drafts",
      {},
      workerEnv,
    );
    expect(response.status).toBe(403);
    const body = await json<{ code: string }>(response);
    expect(body.code).toBe("forbidden");
  });

  it("marks API responses as private and uncacheable", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const response = await apiRequest(app, "GET", "/api/drafts");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("requires a valid Cloudflare Access token outside development", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const response = await app.request(
      "http://localhost/api/drafts",
      {},
      productionEnv(),
    );
    expect(response.status).toBe(401);
  });

  it("accepts requests authenticated by the Access verifier", async () => {
    const app = createTestApp(new FakeGitHubClient(), {
      verifyAccess: authenticated(),
    });

    const response = await app.request(
      "http://localhost/api/drafts",
      {},
      productionEnv(),
    );
    expect(response.status).toBe(200);
  });

  it("also requires authentication for the health-independent content API", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const response = await app.request(
      "http://localhost/api/posts",
      {},
      productionEnv(),
    );
    expect(response.status).toBe(401);
  });

  it("allows unauthenticated health checks with no private data", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const response = await app.request(
      "http://localhost/api/health",
      {},
      productionEnv(),
    );
    expect(response.status).toBe(200);
    const body = await json<{ status: string; githubConfigured: boolean }>(
      response,
    );
    expect(body.status).toBe("ok");
    expect(body.githubConfigured).toBe(true);
  });

  it("blocks GitHub writes in Preview builds even when authenticated", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake, { verifyAccess: authenticated() });

    const previewEnv = productionEnv({
      STUDIO_ENVIRONMENT: "preview",
      STUDIO_GITHUB_WRITES: "false",
    });

    const response = await app.request(
      "http://localhost/api/publication-intents",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost",
        },
        body: JSON.stringify({
          draftId: crypto.randomUUID(),
          action: "commit",
        }),
      },
      previewEnv,
    );

    expect(response.status).toBe(403);
    const body = await json<{ error: string }>(response);
    expect(body.error).toContain("Preview");
    expect(fake.mutations).toEqual([]);
  });
});
