import {
  CONTENT_POSTS_DIR,
  getPostIndexPath,
  isValidPostDirName,
  parsePostSource,
  toSerializedFrontmatter,
} from "@blog/content";
import { BASE_BRANCH, type PublishedPostSummary } from "../../shared/contracts";
import { decodeBase64Text } from "../lib/text";
import type { GitHubClient, GitHubRepository } from "./github/types";

/**
 * Published content API backed by GitHub (spec §10.3).
 *
 * Studio never bundles post content into its own build; published posts are
 * read on demand from the repository. Results are cached in memory briefly to
 * avoid hammering the GitHub API while browsing.
 */

const CACHE_TTL_MS = 60_000;

type CacheEntry = {
  expiresAt: number;
  posts: PublishedPostSummary[];
};

const listCache = new Map<string, CacheEntry>();

const repositoryHtmlBase = (
  repository: GitHubRepository,
  ref: string,
): string =>
  `https://github.com/${repository.owner}/${repository.name}/blob/${ref}`;

/** Runs an async mapper with a concurrency limit. */
const mapLimit = async <T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];
  let cursor = 0;

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        const item = items[index];
        if (item === undefined) return;
        results[index] = await mapper(item);
      }
    },
  );

  await Promise.all(workers);
  return results;
};

const toSummary = (input: {
  dirName: string;
  sha: string;
  body: string;
  repository: GitHubRepository;
  ref: string;
}): PublishedPostSummary | null => {
  const parsed = parsePostSource(input.body);
  if (!parsed.ok) {
    return null;
  }

  const frontmatter = toSerializedFrontmatter(parsed.value.frontmatter);

  return {
    path: getPostIndexPath(input.dirName),
    dirName: input.dirName,
    title: frontmatter.title,
    description: frontmatter.description,
    created: frontmatter.created,
    categories: frontmatter.categories,
    draft: frontmatter.draft,
    sha: input.sha,
    htmlUrl: `${repositoryHtmlBase(input.repository, input.ref)}/${getPostIndexPath(input.dirName)}`,
  };
};

/** Lists published posts from GitHub, newest first. */
export const listPublishedPosts = async (input: {
  github: GitHubClient;
  repository: GitHubRepository;
  ref?: string;
  now?: number;
}): Promise<PublishedPostSummary[]> => {
  const ref = input.ref ?? BASE_BRANCH;
  const cacheKey = `${input.repository.owner}/${input.repository.name}@${ref}`;
  const now = input.now ?? Date.now();
  const cached = listCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.posts;
  }

  const entries = await input.github.listDirectory(CONTENT_POSTS_DIR, ref);
  const directories = entries.filter(
    (entry) => entry.type === "dir" && isValidPostDirName(entry.name),
  );

  const posts = await mapLimit(directories, 5, async (directory) => {
    const file = await input.github.getFile(
      getPostIndexPath(directory.name),
      ref,
    );
    if (!file) return null;

    return toSummary({
      dirName: directory.name,
      sha: file.sha,
      body: decodeBase64Text(file.contentBase64),
      repository: input.repository,
      ref,
    });
  });

  const summaries = (posts.filter(Boolean) as PublishedPostSummary[]).sort(
    (left, right) => {
      const leftTime = left.created ? Date.parse(left.created) : 0;
      const rightTime = right.created ? Date.parse(right.created) : 0;
      return rightTime - leftTime;
    },
  );

  listCache.set(cacheKey, {
    expiresAt: now + CACHE_TTL_MS,
    posts: summaries,
  });

  return summaries;
};

/** Clears the in-memory published post cache (tests). */
export const clearPublishedPostCache = (): void => {
  listCache.clear();
};
