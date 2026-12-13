import {
  getCategoryLabel,
  getTagLabel,
  isValidTaxonomyId,
} from "@blog/content";
import type {
  TaxonomyResponse,
  TaxonomySuggestion,
} from "../../shared/contracts";
import { log } from "../lib/logger";
import type { StudioRuntime } from "../runtime";
import { getBundledContentTaxonomy } from "./content-taxonomy";
import { listPublishedPosts } from "./posts";

/**
 * Taxonomy suggestions for Studio.
 *
 * The list is derived from content rather than a curated constant:
 * - published posts from GitHub (the same content the Web build collects),
 * - a build-time snapshot of `content/posts` when GitHub is unavailable or not
 *   configured (e.g. local development), and
 * - local drafts in D1, so newly invented tags appear before publication.
 *
 * Failure to read GitHub is not fatal: the bundled content snapshot and
 * draft-derived suggestions are still returned.
 */

type Counter = Map<string, number>;

const bump = (counter: Counter, values: readonly string[]): void => {
  for (const value of values) {
    if (isValidTaxonomyId(value)) {
      counter.set(value, (counter.get(value) ?? 0) + 1);
    }
  }
};

const readStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];

const buildSuggestions = (
  counter: Counter,
  labelFor: (value: string) => string,
): TaxonomySuggestion[] =>
  [...counter.entries()]
    .map(([value, count]) => ({ value, label: labelFor(value), count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.label.localeCompare(right.label, "ja"),
    );

/** Collects category/tag suggestions from published posts and local drafts. */
export const collectTaxonomy = async (
  runtime: StudioRuntime,
): Promise<TaxonomyResponse> => {
  const categoryCounts: Counter = new Map();
  const tagCounts: Counter = new Map();
  let draftCount = 0;
  let publishedPostCount = 0;

  const { results } = await runtime.db
    .prepare("SELECT frontmatter FROM drafts")
    .all<{ frontmatter: string }>();

  for (const row of results) {
    draftCount += 1;
    try {
      const frontmatter: unknown = JSON.parse(row.frontmatter);
      if (typeof frontmatter !== "object" || frontmatter === null) continue;
      const record = frontmatter as Record<string, unknown>;
      bump(categoryCounts, readStringArray(record["categories"]));
      bump(tagCounts, readStringArray(record["tags"]));
    } catch {
      // Ignore malformed historical rows; suggestions are best-effort.
    }
  }

  let usedLivePublishedPosts = false;

  if (runtime.config.github) {
    try {
      const github = await runtime.github();
      const posts = await listPublishedPosts({
        github,
        repository: github.getRepository(),
      });
      if (posts.length > 0) {
        publishedPostCount = posts.length;
        for (const post of posts) {
          bump(categoryCounts, post.categories);
          bump(tagCounts, post.tags);
        }
        usedLivePublishedPosts = true;
      }
    } catch (error) {
      log.warn("Taxonomy suggestions could not read published posts", {
        error: error instanceof Error ? error.message : "unknown error",
      });
    }
  }

  // Local development has no GitHub credentials; fall back to the content
  // snapshot bundled at build time so published tags still appear as
  // suggestions.
  if (!usedLivePublishedPosts) {
    const bundled = getBundledContentTaxonomy();
    publishedPostCount = bundled.postCount;
    for (const post of bundled.posts) {
      bump(categoryCounts, post.categories);
      bump(tagCounts, post.tags);
    }
  }

  return {
    categories: buildSuggestions(categoryCounts, getCategoryLabel),
    tags: buildSuggestions(tagCounts, getTagLabel),
    publishedPostCount,
    draftCount,
  };
};
