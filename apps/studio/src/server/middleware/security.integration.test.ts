import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { apiRequest, createTestApp, json } from "../testing/app";
import { FakeGitHubClient } from "../testing/github";

const workerEnv = env as unknown as Env;

const productionEnv = (overrides: Record<string, string> = {}): Env =>
  ({
    ...workerEnv,
    STUDIO_ENVIRONMENT: "production",
    STUDIO_GITHUB_WRITES: "true",
    ALLOWED_HOSTS: "localhost",
    ...overrides,
  }) as unknown as Env;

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

  it("serves API routes without app-side authentication", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const drafts = await app.request(
      "http://localhost/api/drafts",
      {},
      productionEnv(),
    );
    expect(drafts.status).toBe(200);

    const taxonomy = await app.request(
      "http://localhost/api/taxonomy",
      {},
      productionEnv(),
    );
    expect(taxonomy.status).toBe(200);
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

  it("blocks GitHub writes when the deployment disables them", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);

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
      productionEnv({ STUDIO_GITHUB_WRITES: "false" }),
    );

    expect(response.status).toBe(403);
    const body = await json<{ error: string }>(response);
    expect(body.error).toContain("無効");
    expect(fake.mutations).toEqual([]);
  });
});
