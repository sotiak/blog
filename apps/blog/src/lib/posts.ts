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
