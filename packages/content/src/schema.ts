import { z } from "zod";
import { isValidTaxonomyId, MAX_TAXONOMY_ID_LENGTH } from "./taxonomy";

/**
 * Validates a category identifier.
 *
 * Categories are open-ended in frontmatter, but the value is also the URL
 * segment, so it must be URL-safe and reasonably short.
 */
export const taxonomyIdSchema = z.string().superRefine((value, context) => {
  if (!isValidTaxonomyId(value)) {
    context.addIssue({
      code: "custom",
      message: `Category values must be 1-${MAX_TAXONOMY_ID_LENGTH} URL-safe characters (letters, digits, ".", "_" or "-").`,
    });
  }
});

/**
 * Categories are an explicit non-empty set so list pages and badges can render
 * without inferring a fallback bucket.
 *
 * The duplicate check lives here so every transport that reuses this schema
 * rejects exactly what the Astro build rejects.
 */
export const categoriesSchema = z
  .array(taxonomyIdSchema)
  .min(1, {
    message: "At least one category is required.",
  })
  .refine((categories) => new Set(categories).size === categories.length, {
    message: "Duplicate categories are not allowed.",
  });

/**
 * Schema for local Markdown posts.
 *
 * Frontmatter is strict so typos like `descripton` or `catgories` fail during
 * content sync instead of being silently ignored. Categories are open-ended;
 * the Web build derives the category pages from published posts.
 */
export const postSchema = z.strictObject({
  title: z.string(),
  description: z.string(),
  created: z.coerce.date(),
  draft: z.boolean().default(true),
  id: z.string(),
  categories: categoriesSchema,
});

/** Parsed post frontmatter, with `created` coerced to a Date. */
export type PostFrontmatter = z.output<typeof postSchema>;

/** Raw post frontmatter shape as stored in Markdown and JSON. */
export type PostFrontmatterInput = z.input<typeof postSchema>;

/**
 * Frontmatter as transported over JSON (D1) and the HTTP API.
 *
 * This is the single schema for the serialized shape: `created` stays an ISO
 * 8601 string because JSON has no date type, while every other rule (field
 * lengths, category rules) matches `postSchema`. Studio imports this instead
 * of mirroring the rules, so it cannot publish what the Astro build rejects.
 */
export const serializedFrontmatterSchema = z.strictObject({
  title: z.string().min(1).max(200),
  description: z.string().max(2000),
  created: z.iso.datetime(),
  draft: z.boolean(),
  id: z.string().min(1).max(200),
  categories: categoriesSchema,
});

/** Validated frontmatter in its JSON transport shape (`created` as a string). */
export type SerializedFrontmatter = z.infer<typeof serializedFrontmatterSchema>;

/**
 * Frontmatter as stored in JSON (D1) and sent over the API.
 *
 * Kept as an alias of the schema-derived type so there is one definition of
 * the serialized shape.
 */
export type SerializedPostFrontmatter = SerializedFrontmatter;
