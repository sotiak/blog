/**
 * Web build verification.
 *
 * Phase 0 of the migration must preserve existing URLs, post IDs, image
 * references, RSS, Sitemap and Pagefind. This script inspects the Astro build
 * output and fails when any of those artifacts is missing.
 *
 * Run after `pnpm build:web`:
 *
 * ```sh
 * pnpm run verify:web
 * ```
 */

import {
  CONTENT_POSTS_DIR,
  getPostIndexPath,
  parsePostSource,
  toSerializedFrontmatter,
} from "@blog/content";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const outputDir =
  process.env["WEB_BUILD_OUTPUT"] ??
  path.join(
    repositoryRoot,
    "apps/web/.cloudflare/output/v1/workers/default/assets",
  );

const errors: string[] = [];
const warnings: string[] = [];

const fail = (message: string) => errors.push(message);
const warn = (message: string) => warnings.push(message);

const exists = async (filePath: string): Promise<boolean> =>
  fs
    .access(filePath)
    .then(() => true)
    .catch(() => false);

const read = (filePath: string): Promise<string> =>
  fs.readFile(filePath, "utf8");

const assertFile = async (relativePath: string) => {
  if (!(await exists(path.join(outputDir, relativePath)))) {
    fail(`missing build artifact: ${relativePath}`);
  }
};

type Post = {
  dirName: string;
  id: string;
  title: string;
  draft: boolean;
  categories: string[];
  tags: string[];
};

const loadPosts = async (): Promise<Post[]> => {
  const postsRoot = path.join(repositoryRoot, CONTENT_POSTS_DIR);
  const entries = await fs.readdir(postsRoot, { withFileTypes: true });
  const posts: Post[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;

    try {
      const source = await read(path.join(postsRoot, entry.name, "index.md"));
      const parsed = parsePostSource(source);
      if (!parsed.ok) {
        fail(`${CONTENT_POSTS_DIR}/${entry.name}: ${parsed.error}`);
        continue;
      }

      const frontmatter = toSerializedFrontmatter(parsed.value.frontmatter);
      posts.push({
        dirName: entry.name,
        id: frontmatter.id,
        title: frontmatter.title,
        draft: frontmatter.draft,
        categories: frontmatter.categories,
        tags: frontmatter.tags,
      });
    } catch {
      fail(`${CONTENT_POSTS_DIR}/${entry.name}: missing index.md`);
    }
  }

  return posts;
};

const main = async () => {
  if (!(await exists(outputDir))) {
    fail(
      `build output not found at ${outputDir}. Run \`pnpm build:web\` first.`,
    );
    report();
    return;
  }

  const posts = await loadPosts();
  const published = posts.filter((post) => !post.draft);
  if (published.length === 0) {
    fail("no published posts were found");
  }

  for (const relativePath of [
    "index.html",
    "about.html",
    "404.html",
    "search.html",
    "categories.html",
    "tags.html",
    "rss.xml",
    "sitemap-index.xml",
    "sitemap-0.xml",
    "pagefind/pagefind.js",
  ]) {
    await assertFile(relativePath);
  }

  const pagefindIndex = path.join(outputDir, "pagefind/index");
  if (
    !(await exists(pagefindIndex)) ||
    (await fs.readdir(pagefindIndex)).length === 0
  ) {
    fail("pagefind index is empty");
  }

  const postHtml = new Map<string, string>();
  for (const post of published) {
    const htmlPath = path.join(outputDir, "posts", `${post.dirName}.html`);
    if (!(await exists(htmlPath))) {
      fail(`missing post page: posts/${post.dirName}.html`);
      continue;
    }

    const html = await read(htmlPath);
    postHtml.set(post.dirName, html);

    if (!html.includes(`data-post-id="${post.id}"`)) {
      fail(
        `posts/${post.dirName}.html does not expose the published post ID ${post.id}`,
      );
    }

    for (const match of html.matchAll(/(?:src|href)="(\/_astro\/[^"]+)"/g)) {
      const asset = match[1];
      if (!asset) continue;
      const relative = decodeURIComponent(asset.replace(/^\//, ""));
      if (!(await exists(path.join(outputDir, relative)))) {
        fail(`posts/${post.dirName}.html references missing asset ${asset}`);
      }
    }
  }

  // Draft posts must not be rendered.
  for (const post of posts.filter((entry) => entry.draft)) {
    if (await exists(path.join(outputDir, "posts", `${post.dirName}.html`))) {
      fail(`draft post was rendered: posts/${post.dirName}.html`);
    }
  }

  const categories = new Set(published.flatMap((post) => post.categories));
  for (const category of categories) {
    await assertFile(`categories/${category}.html`);
  }

  const tags = new Set(published.flatMap((post) => post.tags));
  for (const tag of tags) {
    await assertFile(`tags/${tag}.html`);
  }

  const rss = await read(path.join(outputDir, "rss.xml"));
  const sitemap = await read(path.join(outputDir, "sitemap-0.xml"));
  for (const post of published) {
    if (!rss.includes(`/posts/${post.dirName}/`)) {
      fail(`rss.xml is missing /posts/${post.dirName}/`);
    }
    if (!sitemap.includes(`/posts/${post.dirName}`)) {
      fail(`sitemap-0.xml is missing /posts/${post.dirName}`);
    }
  }

  // Every post image referenced in Markdown should have been transformed into
  // a hashed Astro asset and copied to the build output.
  for (const post of published) {
    const source = await read(
      path.join(repositoryRoot, getPostIndexPath(post.dirName)),
    );
    const parsed = parsePostSource(source);
    if (!parsed.ok) continue;

    for (const match of parsed.value.body.matchAll(
      /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
    )) {
      const reference = match[1];
      if (!reference || /^(?:https?:|data:)/.test(reference)) continue;
      const html = postHtml.get(post.dirName);
      if (!html) continue;

      const stem = path
        .basename(reference)
        .replace(/\.[^.]+$/, "")
        .replace(/^<|>$/g, "");
      if (!html.includes(`/_astro/${stem}.`)) {
        warn(
          `posts/${post.dirName}.html does not obviously contain image ${reference}`,
        );
      }
    }
  }

  report();
};

const report = () => {
  for (const warning of warnings) {
    console.warn(`⚠ ${warning}`);
  }
  for (const error of errors) {
    console.error(`✖ ${error}`);
  }

  console.log(
    `\nWeb build verification: ${errors.length} errors, ${warnings.length} warnings.`,
  );

  if (errors.length > 0) {
    process.exitCode = 1;
  }
};

await main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
