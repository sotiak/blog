import { beforeEach, describe, expect, it } from "vitest";
import { clearPublishedPostCache } from "../../src/server/services/posts";
import { apiRequest, createTestApp, json, resetStorage } from "./fakes/app";
import { FakeGitHubClient } from "./fakes/github";

const postFrontmatter = (title: string, id: string): string =>
  [
    "---",
    `title: "${title}"`,
    'description: ""',
    "created: 2026-01-02T03:04:05.000Z",
    "draft: false",
    `id: ${id}`,
    "categories: [tech]",
    "tags: [random]",
    "---",
    "Body text.",
  ].join("\n");

const createFake = (): FakeGitHubClient =>
  new FakeGitHubClient({
    files: {
      "content/posts/20260102-hello/index.md": postFrontmatter(
        "Hello",
        "id-hello",
      ),
      "content/posts/legacy-post/index.md": postFrontmatter(
        "Legacy",
        "id-legacy",
      ),
      "content/posts/broken/index.md": "no frontmatter here",
    },
  });

describe("published posts API", () => {
  beforeEach(async () => {
    clearPublishedPostCache();
    await resetStorage();
  });

  it("lists valid published posts from GitHub", async () => {
    const app = createTestApp(createFake());

    const response = await apiRequest(app, "GET", "/api/posts");
    expect(response.status).toBe(200);
    const body = await json<{
      posts: Array<{ dirName: string; title: string; path: string }>;
    }>(response);

    expect(body.posts.map((post) => post.dirName).sort()).toEqual([
      "20260102-hello",
      "legacy-post",
    ]);
    expect(body.posts.map((post) => post.title).sort()).toEqual([
      "Hello",
      "Legacy",
    ]);
    expect(body.posts[0]?.path).toMatch(/^content\/posts\//);
  });

  it("loads one published post with its Markdown body", async () => {
    const app = createTestApp(createFake());

    const response = await apiRequest(app, "GET", "/api/posts/20260102-hello");
    expect(response.status).toBe(200);
    const body = await json<{
      post: {
        title: string;
        markdown: string;
        frontmatter: Record<string, unknown> | null;
        warnings: string[];
      };
    }>(response);

    expect(body.post.title).toBe("Hello");
    expect(body.post.markdown).toContain("Body text.");
    expect(body.post.frontmatter?.["id"]).toBe("id-hello");
    expect(body.post.warnings).toEqual([]);
  });

  it("returns invalid posts with warnings instead of crashing", async () => {
    const app = createTestApp(createFake());

    const response = await apiRequest(app, "GET", "/api/posts/broken");
    expect(response.status).toBe(200);
    const body = await json<{
      post: { frontmatter: unknown; warnings: string[]; markdown: string };
    }>(response);
    expect(body.post.frontmatter).toBeNull();
    expect(body.post.warnings.length).toBeGreaterThan(0);
    expect(body.post.markdown).toContain("no frontmatter");
  });

  it("rejects invalid directory names and missing posts", async () => {
    const app = createTestApp(createFake());

    const traversal = await apiRequest(
      app,
      "GET",
      "/api/posts/..%2F..%2Fpackage.json",
    );
    expect(traversal.status).toBe(404);

    const missing = await apiRequest(app, "GET", "/api/posts/not-there");
    expect(missing.status).toBe(404);
  });

  it("maps GitHub failures to a 502 without leaking details", async () => {
    const fake = createFake();
    const app = createTestApp(fake);
    const { GitHubError } =
      await import("../../src/server/services/github/types");
    fake.failWith(new GitHubError("boom"));

    const response = await apiRequest(app, "GET", "/api/posts");
    expect(response.status).toBe(502);
    const body = await json<{ code: string; error: string }>(response);
    expect(body.code).toBe("github_error");
    expect(body.error).not.toContain("boom");
  });
});
