import { getPostUrlPath } from "@blog/content";
import type { CollectionEntry } from "astro:content";
import { getCollection } from "astro:content";

/**
 * Post queries for the Web build.
 *
 * Astro caches `getCollection` calls for the duration of a build, so pages can
 * call these helpers freely instead of re-implementing the draft filter.
 */
export type Post = CollectionEntry<"posts">;

/** All posts, including drafts. */
export const getAllPosts = (): Promise<Post[]> => getCollection("posts");

const byCreatedDesc = (a: Post, b: Post): number =>
  b.data.created.valueOf() - a.data.created.valueOf();

/** Published posts, newest first. */
export const getPublishedPosts = async (): Promise<Post[]> =>
  (await getAllPosts()).filter((post) => !post.data.draft).sort(byCreatedDesc);

/** Public URL path for a post, following the shared content path rules. */
export const getPostHref = (post: Post): string => getPostUrlPath(post.id);

/**
 * View transition name shared by a post's list element and detail element.
 * The prefix keeps the identifier valid even when the post id starts with a
 * digit or contains path separators.
 */
const getPostTransitionName = (post: Post, part: string): string =>
  `post-${part}-${post.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

/** Shared view transition name for a post's title. */
export const getPostTitleTransitionName = (post: Post): string =>
  getPostTransitionName(post, "title");

/** Shared view transition name for a post's date. */
export const getPostDateTransitionName = (post: Post): string =>
  getPostTransitionName(post, "date");
