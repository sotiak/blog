import { parsePostSource } from "@blog/content";
import { log } from "../lib/logger";

/**
 * Published-content taxonomy snapshot bundled at build time.
 *
 * Studio's Worker cannot read the repository filesystem at runtime, and local
 * development has no GitHub App credentials. Bundling just the frontmatter of
 * `content/posts/**\/index.md` keeps the tag/category suggestions in sync with
 * the Content Collections source without shipping post bodies or images.
 *
 * Production still prefers the live GitHub listing; this snapshot is the
 * fallback when GitHub is unavailable or not configured.
 */

type ContentPostTaxonomy = {
  categories: string[];
  tags: string[];
};

export type BundledContentTaxonomy = {
  posts: readonly ContentPostTaxonomy[];
  postCount: number;
};

const sources = import.meta.glob("../../../../../content/posts/*/index.md", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;

const parseSources = (): BundledContentTaxonomy => {
  const posts: ContentPostTaxonomy[] = [];

  for (const [path, source] of Object.entries(sources)) {
    const parsed = parsePostSource(source);
    if (!parsed.ok) {
      log.warn("Bundled content taxonomy skipped an invalid post", {
        path,
        error: parsed.error,
      });
      continue;
    }

    if (parsed.value.frontmatter.draft) continue;

    posts.push({
      categories: parsed.value.frontmatter.categories,
      tags: parsed.value.frontmatter.tags,
    });
  }

  return { posts, postCount: posts.length };
};

let cached: BundledContentTaxonomy | null = null;

/** Returns the build-time taxonomy snapshot of published content. */
export const getBundledContentTaxonomy = (): BundledContentTaxonomy => {
  cached ??= parseSources();
  return cached;
};
