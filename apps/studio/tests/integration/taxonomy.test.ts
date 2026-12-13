import { beforeEach, describe, expect, it } from "vitest";
import { clearPublishedPostCache } from "../../src/server/services/posts";
import { apiRequest, createTestApp, json, resetStorage } from "./fakes/app";
import { FakeGitHubClient } from "./fakes/github";

const postFrontmatter = (
  title: string,
  categories: string[],
  tags: string[],
): string =>
  [
    "---",
    `title: "${title}"`,
    'description: ""',
    "created: 2026-01-02T03:04:05.000Z",
    "draft: false",
    `id: ${title.toLowerCase().replace(/\s+/g, "-")}`,
    `categories: [${categories.join(", ")}]`,
    `tags: [${tags.join(", ")}]`,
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
        "content/posts/20260102-one/index.md": postFrontmatter(
          "One",
          ["tech", "diary"],
          ["typescript", "custom-tag"],
        ),
        "content/posts/20260103-two/index.md": postFrontmatter(
          "Two",
          ["tech"],
          ["typescript"],
        ),
      },
    });
    const app = createTestApp(fake);

    // A local draft can introduce values that are not published yet.
    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: {
        title: "Local draft",
        slug: "local-draft",
        categories: ["research-notes"],
        tags: ["experiment"],
      },
    });
    expect(created.status).toBe(201);

    const response = await apiRequest(app, "GET", "/api/taxonomy");
    expect(response.status).toBe(200);
    const body = await json<{
      categories: Array<{ value: string; label: string; count: number }>;
      tags: Array<{ value: string; label: string; count: number }>;
      publishedPostCount: number;
      draftCount: number;
    }>(response);

    expect(body.publishedPostCount).toBe(2);
    expect(body.draftCount).toBe(1);

    const categoryValues = body.categories.map((entry) => entry.value);
    expect(categoryValues).toContain("tech");
    expect(categoryValues).toContain("diary");
    expect(categoryValues).toContain("research-notes");
    // tech appears in both published posts; diary only once.
    expect(body.categories.find((entry) => entry.value === "tech")?.label).toBe(
      "Tech",
    );
    expect(body.categories.find((entry) => entry.value === "tech")?.count).toBe(
      2,
    );
    expect(
      body.categories.find((entry) => entry.value === "diary")?.count,
    ).toBe(1);

    const tagValues = body.tags.map((entry) => entry.value);
    expect(tagValues).toEqual(
      expect.arrayContaining(["typescript", "custom-tag", "experiment"]),
    );
    expect(body.tags.find((entry) => entry.value === "typescript")?.count).toBe(
      2,
    );

    // The suggestions endpoint must never write to GitHub.
    expect(fake.mutations).toEqual([]);
  });

  it("still returns draft suggestions when GitHub is unavailable", async () => {
    const fake = new FakeGitHubClient();
    const { GitHubError } =
      await import("../../src/server/services/github/types");
    fake.failWith(new GitHubError("offline"));
    const app = createTestApp(fake);

    await apiRequest(app, "POST", "/api/drafts", {
      body: {
        title: "Draft only",
        slug: "draft-only",
        categories: ["notes"],
        tags: ["idea"],
      },
    });

    const response = await apiRequest(app, "GET", "/api/taxonomy");
    expect(response.status).toBe(200);
    const body = await json<{
      categories: Array<{ value: string }>;
      tags: Array<{ value: string }>;
      publishedPostCount: number;
      draftCount: number;
    }>(response);

    // Without GitHub credentials Studio falls back to the build-time snapshot
    // of `content/posts`, then adds local-draft values on top.
    expect(body.publishedPostCount).toBeGreaterThan(0);
    expect(body.draftCount).toBe(1);
    expect(body.categories.map((entry) => entry.value)).toContain("notes");
    expect(body.tags.map((entry) => entry.value)).toContain("idea");
    // A tag that only exists in the repository content, not in drafts.
    expect(body.tags.map((entry) => entry.value)).toContain("random");
    expect(body.categories.map((entry) => entry.value)).toContain("tech");
  });
});
