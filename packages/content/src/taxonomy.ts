/**
 * Shared category rules for posts.
 *
 * Categories are open-ended, author-defined identifiers. The values are also
 * used as URL segments (`/categories/<id>`), so they must stay URL-safe.
 * Display labels for well-known values are overridable via the label map
 * below; unknown values render as themselves.
 *
 * The Web build derives the available categories from published posts, and
 * Studio collects suggestions from both published posts and local drafts.
 */

/** A category value with an optional display-label override. */
export type CategoryDefinition = {
  id: string;
  label: string;
};

/** Maximum length of a category identifier. */
export const MAX_TAXONOMY_ID_LENGTH = 64;

/**
 * Category identifiers are used verbatim in URLs.
 *
 * Uppercase letters are allowed for backwards compatibility with existing
 * content (`Nix`), but whitespace and Unicode are not.
 */
export const TAXONOMY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Returns whether a value can be used as a category identifier. */
export const isValidTaxonomyId = (value: string): boolean =>
  value.length > 0 &&
  value.length <= MAX_TAXONOMY_ID_LENGTH &&
  TAXONOMY_ID_PATTERN.test(value);

/**
 * Display-label overrides for existing categories.
 *
 * This is not a closed set: any URL-safe value is accepted in frontmatter.
 */
export const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  tech: "Tech",
  journal: "Journal",
};

/** Resolves a category ID to its display label. */
export const getCategoryLabel = (id: string): string =>
  CATEGORY_LABELS[id] ?? id;

/**
 * Counts how often each category is used.
 *
 * A post has exactly one category, so callers pass one ID per post. Invalid
 * IDs are ignored: the categories a page renders are always the validated
 * ones from frontmatter, and counting is best-effort in Studio.
 *
 * Shared by the Web category pages and Studio's taxonomy suggestions so both
 * agree on the number of posts behind a category.
 */
export const countCategories = (ids: Iterable<string>): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const id of ids) {
    if (isValidTaxonomyId(id)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  return counts;
};

/** Builds category definitions for the given IDs in display-label order. */
export const getCategoryDefinitions = (
  ids: Iterable<string> = [],
): CategoryDefinition[] => {
  const unique = new Set<string>();
  for (const id of ids) {
    if (isValidTaxonomyId(id)) {
      unique.add(id);
    }
  }

  return [...unique]
    .map((id) => ({ id, label: getCategoryLabel(id) }))
    .sort((left, right) =>
      left.label.localeCompare(right.label, "ja", { numeric: true }),
    );
};
