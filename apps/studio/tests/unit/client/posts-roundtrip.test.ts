import { analyzeMarkdown, compareMarkdownAst } from "@blog/content";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createMarkdownManager } from "../../../src/client/editor/extensions";

/**
 * Key Phase 1 acceptance test.
 *
 * Every real post that `analyzeMarkdown` considers rich-editor safe must
 * survive Markdown → Tiptap JSON → Markdown without semantic changes. Posts
 * with unsupported syntax are intentionally excluded (they open in source mode).
 *
 * If a post starts failing here, fix the extension kit instead of skipping the
 * post. The skip list below is empty on purpose.
 */
const postsDir = path.resolve(
  import.meta.dirname,
  "../../../../../content/posts",
);
const manager = createMarkdownManager();

const stripFrontmatter = (source: string): string => {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(source);
  return match ? source.slice(match[0].length) : source;
};

type LoadedPost = {
  dirName: string;
  body: string;
};

const loadPosts = async (): Promise<LoadedPost[]> => {
  const entries = await readdir(postsDir, { withFileTypes: true });
  const posts: LoadedPost[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const source = await readFile(
        path.join(postsDir, entry.name, "index.md"),
        "utf8",
      );
      posts.push({ dirName: entry.name, body: stripFrontmatter(source) });
    } catch {
      // Directories without index.md are not posts.
    }
  }

  return posts.sort((left, right) => left.dirName.localeCompare(right.dirName));
};

const posts = await loadPosts();
const richSafe = posts.filter(
  (post) => analyzeMarkdown(post.body).canUseRichEditor,
);
const unsupported = posts.filter(
  (post) => !analyzeMarkdown(post.body).canUseRichEditor,
);

describe("real post Markdown round trip", () => {
  it("finds the checked-in posts", () => {
    expect(posts.length).toBeGreaterThan(0);
    expect(richSafe.length).toBeGreaterThan(0);
  });

  for (const post of richSafe) {
    it(`round-trips ${post.dirName} without semantic changes`, () => {
      const json = manager.parse(post.body);
      const converted = manager.serialize(json);
      const comparison = compareMarkdownAst(post.body, converted);

      expect(
        comparison.equal,
        `${post.dirName}: ${JSON.stringify(comparison.differences.slice(0, 3))}`,
      ).toBe(true);
    });
  }

  it("keeps unsupported posts out of rich mode (source mode fallback)", () => {
    // These posts contain raw HTML, MDX, footnotes or similar syntax. They must
    // be detected so the editor can refuse rich editing instead of losing it.
    expect(unsupported.length).toBeGreaterThan(0);
    for (const post of unsupported) {
      const analysis = analyzeMarkdown(post.body);
      expect(analysis.canUseRichEditor, post.dirName).toBe(false);
      expect(analysis.features.length, post.dirName).toBeGreaterThan(0);
    }
  });
});
