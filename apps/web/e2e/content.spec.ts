import { parsePostSource } from "@blog/content";
import { expect, test } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Site coverage driven by the checked-in posts.
 *
 * The route list comes from `content/posts` rather than a hand-written list, so
 * adding or removing a post automatically extends what the build is expected to
 * serve.
 */

const postsRoot = fileURLToPath(
  new URL("../../../content/posts/", import.meta.url),
);

type Post = {
  dirName: string;
  draft: boolean;
  id: string;
  categories: string[];
  tags: string[];
};

const posts: Post[] = readdirSync(postsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
  .map((entry) => {
    const source = readFileSync(
      path.join(postsRoot, entry.name, "index.md"),
      "utf8",
    );
    const parsed = parsePostSource(source);

    if (!parsed.ok) {
      throw new Error(`${entry.name}: ${parsed.error}`);
    }

    const { draft, id, categories, tags } = parsed.value.frontmatter;
    return { dirName: entry.name, draft, id, categories, tags };
  });

const published = posts.filter((post) => !post.draft);
const drafts = posts.filter((post) => post.draft);

const categories = [...new Set(published.flatMap((post) => post.categories))];
const tags = [...new Set(published.flatMap((post) => post.tags))];

for (const post of published) {
  test(`renders published post ${post.dirName}`, async ({ page }) => {
    const response = await page.goto(`/posts/${post.dirName}`);

    expect(response?.status()).toBe(200);
    await expect(page.locator("article")).not.toBeEmpty();
    await expect(page.locator("upvote-button")).toHaveAttribute(
      "data-post-id",
      post.id,
    );
  });
}

for (const post of drafts) {
  test(`does not render draft ${post.dirName}`, async ({ request }) => {
    const response = await request.get(`/posts/${post.dirName}`);

    expect(response.status()).toBe(404);
  });
}

test("renders every category and tag page", async ({ request }) => {
  for (const category of categories) {
    const response = await request.get(`/categories/${category}`);
    expect(response.status(), `category: ${category}`).toBe(200);
  }

  for (const tag of tags) {
    const response = await request.get(`/tags/${tag}`);
    expect(response.status(), `tag: ${tag}`).toBe(200);
  }
});

test("lists every published post in the RSS feed", async ({ request }) => {
  const response = await request.get("/rss.xml");
  expect(response.status()).toBe(200);

  const feed = await response.text();
  for (const post of published) {
    expect(feed, post.dirName).toContain(`/posts/${post.dirName}/`);
  }
});
