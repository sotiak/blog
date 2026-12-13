import { postSchema } from "@blog/content";
import { glob } from "astro/loaders";
import { defineCollection } from "astro:content";

/**
 * Local Markdown posts.
 *
 * Published content lives in the repository-root `content/posts` directory so
 * Studio and the CLI can treat Git as the single source of truth. The loader
 * keeps Markdown rendering available, unlike the file loader used for plain
 * JSON collections.
 */
const posts = defineCollection({
  // Keep post templates prefixed with `_` so they stay out of this glob.
  loader: glob({
    pattern: "**/[^_]*.md",
    base: "../../content/posts",
    retainBody: false,
  }),
  schema: postSchema,
});

export const collections = {
  posts,
};
