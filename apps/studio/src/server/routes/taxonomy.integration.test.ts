import { beforeEach, describe, expect, it } from "vitest";
import { clearPublishedPostCache } from "../services/posts";
import { apiRequest, createTestApp, json, resetStorage } from "../testing/app";
import { FakeGitHubClient } from "../testing/github";

const postFrontmatter = (title: string, category: string): string =>
  [
    "---",
    `title: "${title}"`,
    'description: ""',
    "created: 2026-01-02T03:04:05.000Z",
    "draft: false",
    `id: ${title.toLowerCase().replace(/\s+/g, "-")}`,
    `category: ${category}`,
    "---",
    "Body text.",
  ].join("\n");

describe("taxonomy API", () => {
  beforeEach(async () => {
    clearPublishedPostCache();
    await resetStorage();
  });

  it("collects suggestions from published posts and local drafts", async () => {
    const fake = new FakeGitHubClient({
      files: {
        "content/posts/20260102-one/index.md": postFrontmatter("One", "tech"),
        "content/posts/20260103-two/index.md": postFrontmatter("Two", "tech"),
        "content/posts/20260104-three/index.md": postFrontmatter(
          "Three",
          "diary",
        ),
      },
    });
    const app = createTestApp(fake);

    // A local draft can introduce values that are not published yet.
    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: {
        title: "Local draft",
        slug: "local-draft",
        category: "research-notes",
      },
    });
    expect(created.status).toBe(201);

    const response = await apiRequest(app, "GET", "/api/taxonomy");
    expect(response.status).toBe(200);
    const body = await json<{
      categories: Array<{ value: string; label: string; count: number }>;
      publishedPostCount: number;
      draftCount: number;
    }>(response);

    expect(body.publishedPostCount).toBe(3);
    expect(body.draftCount).toBe(1);

    const categoryValues = body.categories.map((entry) => entry.value);
    expect(categoryValues).toContain("tech");
    expect(categoryValues).toContain("diary");
    expect(categoryValues).toContain("research-notes");
    // tech appears in two published posts; diary only once.
    expect(body.categories.find((entry) => entry.value === "tech")?.label).toBe(
      "Tech",
    );
    expect(body.categories.find((entry) => entry.value === "tech")?.count).toBe(
      2,
    );
    expect(
      body.categories.find((entry) => entry.value === "diary")?.count,
    ).toBe(1);

    // The suggestions endpoint must never write to GitHub.
    expect(fake.mutations).toEqual([]);
  });

  it("still returns draft suggestions when GitHub is unavailable", async () => {
    const fake = new FakeGitHubClient();
    const { GitHubError } = await import("../services/github/types");
    fake.failWith(new GitHubError("offline"));
    const app = createTestApp(fake);

    await apiRequest(app, "POST", "/api/drafts", {
      body: {
        title: "Draft only",
        slug: "draft-only",
        category: "notes",
      },
    });

    const response = await apiRequest(app, "GET", "/api/taxonomy");
    expect(response.status).toBe(200);
    const body = await json<{
      categories: Array<{ value: string }>;
      publishedPostCount: number;
      draftCount: number;
    }>(response);

    // Without GitHub credentials Studio falls back to the build-time snapshot
    // of `content/posts`, then adds local-draft values on top.
    expect(body.publishedPostCount).toBeGreaterThan(0);
    expect(body.draftCount).toBe(1);
    expect(body.categories.map((entry) => entry.value)).toContain("notes");
    // A category that only exists in the repository content, not in drafts.
    expect(body.categories.map((entry) => entry.value)).toContain("tech");
  });
});
