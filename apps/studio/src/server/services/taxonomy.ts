import { countCategories, getCategoryLabel } from "@blog/content";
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
 * - local drafts in D1, so newly invented categories appear before publication.
 *
 * Failure to read GitHub is not fatal: the bundled content snapshot and
 * draft-derived suggestions are still returned.
 */

const buildSuggestions = (
  counter: Map<string, number>,
  labelFor: (value: string) => string,
): TaxonomySuggestion[] =>
  [...counter.entries()]
    .map(([value, count]) => ({ value, label: labelFor(value), count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.label.localeCompare(right.label, "ja"),
    );

/** Reads the category of a stored D1 draft; malformed rows are ignored. */
const readDraftCategory = (json: string): string | null => {
  try {
    const frontmatter: unknown = JSON.parse(json);
    if (typeof frontmatter !== "object" || frontmatter === null) return null;
    const category = (frontmatter as Record<string, unknown>)["category"];
    return typeof category === "string" ? category : null;
  } catch {
    return null;
  }
};

/** Collects category/tag suggestions from published posts and local drafts. */
export const collectTaxonomy = async (
  runtime: StudioRuntime,
): Promise<TaxonomyResponse> => {
  const observedCategories: string[] = [];
  let draftCount = 0;
  let publishedPostCount = 0;

  const { results } = await runtime.db
    .prepare("SELECT frontmatter FROM drafts")
    .all<{ frontmatter: string }>();

  for (const row of results) {
    draftCount += 1;
    const category = readDraftCategory(row.frontmatter);
    if (category !== null) {
      observedCategories.push(category);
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
          observedCategories.push(post.category);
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
  // snapshot bundled at build time so published categories still appear as
  // suggestions.
  if (!usedLivePublishedPosts) {
    const bundled = getBundledContentTaxonomy();
    publishedPostCount = bundled.postCount;
    for (const post of bundled.posts) {
      observedCategories.push(post.category);
    }
  }

  return {
    categories: buildSuggestions(
      countCategories(observedCategories),
      getCategoryLabel,
    ),
    publishedPostCount,
    draftCount,
  };
};
