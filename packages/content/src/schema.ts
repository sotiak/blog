import { z } from "zod";
import { isValidTaxonomyId, MAX_TAXONOMY_ID_LENGTH } from "./taxonomy";

/**
 * Validates a category/tag identifier.
 *
 * Categories and tags are open-ended in frontmatter, but the value is also the
 * URL segment, so it must be URL-safe and reasonably short.
 */
const taxonomyIdSchema = z.string().superRefine((value, context) => {
  if (!isValidTaxonomyId(value)) {
    context.addIssue({
      code: "custom",
      message: `Category/tag values must be 1-${MAX_TAXONOMY_ID_LENGTH} URL-safe characters (letters, digits, ".", "_" or "-").`,
    });
  }
});

/**
 * Categories are an explicit non-empty set so list pages and badges can render
 * without inferring a fallback bucket.
 */
const categoriesSchema = z
  .array(taxonomyIdSchema)
  .min(1, {
    message: "At least one category is required.",
  })
  .refine((categories) => new Set(categories).size === categories.length, {
    message: "Duplicate categories are not allowed.",
  });

/**
 * Optional tags. Missing tags become an empty array so consumers can always
 * map and filter tags without checking for undefined.
 */
const tagSchema = z
  .array(taxonomyIdSchema)
  .default([])
  .refine((tags) => new Set(tags).size === tags.length, {
    message: "Duplicate tags are not allowed.",
  });

/**
 * Schema for local Markdown posts.
 *
 * Frontmatter is strict so typos like `descripton` or `catgories` fail during
 * content sync instead of being silently ignored. Categories and tags are
 * open-ended; the Web build derives the taxonomy pages from published posts.
 */
export const postSchema = z.strictObject({
  title: z.string(),
  description: z.string(),
  created: z.coerce.date(),
  draft: z.boolean().default(true),
  id: z.string(),
  categories: categoriesSchema,
  tags: tagSchema,
});

/** Parsed post frontmatter, with `created` coerced to a Date. */
export type PostFrontmatter = z.output<typeof postSchema>;

/** Raw post frontmatter shape as stored in Markdown and JSON. */
export type PostFrontmatterInput = z.input<typeof postSchema>;

/**
 * Frontmatter as stored in JSON (D1) and sent over the API.
 *
 * `created` stays an ISO 8601 string because JSON has no date type. This is the
 * shape accepted by `postSchema`.
 */
export type SerializedPostFrontmatter = {
  title: string;
  description: string;
  created: string;
  draft: boolean;
  id: string;
  categories: string[];
  tags: string[];
};
