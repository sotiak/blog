/**
 * Shared taxonomy rules for posts.
 *
 * Categories and tags are open-ended, author-defined identifiers. The values
 * are also used as URL segments (`/categories/<id>`, `/tags/<id>`), so they
 * must stay URL-safe. Display labels for well-known values are overridable via
 * the label maps below; unknown values render as themselves.
 *
 * The Web build derives the available categories/tags from published posts,
 * and Studio collects suggestions from both published posts and local drafts.
 */

/** A taxonomy value with an optional display-label override. */
export type TaxonomyDefinition = {
  id: string;
  label: string;
};

/** Backwards-compatible alias for tag definitions. */
export type TagDefinition = TaxonomyDefinition;

/** Backwards-compatible alias for category definitions. */
export type CategoryDefinition = TaxonomyDefinition;

/** Maximum length of a category/tag identifier. */
export const MAX_TAXONOMY_ID_LENGTH = 64;

/**
 * Category and tag identifiers are used verbatim in URLs.
 *
 * Uppercase letters are allowed for backwards compatibility with existing
 * content (`Nix`), but whitespace and Unicode are not.
 */
export const TAXONOMY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Returns whether a value can be used as a category/tag identifier. */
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
  "scrap-notes": "Scrap Notes",
};

/**
 * Display-label overrides for frequently used tags.
 *
 * Unknown tags fall back to the tag value itself, so authors can introduce
 * tags without touching this map.
 */
export const TAG_LABELS: Readonly<Record<string, string>> = {
  security: "セキュリティ",
  random: "雑記",
  "tree-sitter": "Tree-sitter",
  astro: "Astro",
  cloudflare: "Cloudflare",
  "raspberry-pi": "Raspberry Pi",
  puppeteer: "Puppeteer",
  typescript: "TypeScript",
  deno: "Deno",
  npm: "npm",
  rollup: "rollup",
  browser: "Browser",
  rfc: "RFC",
  "site-updates": "Site updates",
  "weekly-report": "Weekly report",
};

/** Resolves a category ID to its display label. */
export const getCategoryLabel = (id: string): string =>
  CATEGORY_LABELS[id] ?? id;

/** Resolves a tag ID to its display label. */
export const getTagLabel = (id: string): string => TAG_LABELS[id] ?? id;

const toDefinitions = (
  ids: Iterable<string>,
  labelFor: (id: string) => string,
): TaxonomyDefinition[] => {
  const unique = new Set<string>();
  for (const id of ids) {
    if (isValidTaxonomyId(id)) {
      unique.add(id);
    }
  }

  return [...unique]
    .map((id) => ({ id, label: labelFor(id) }))
    .sort((left, right) =>
      left.label.localeCompare(right.label, "ja", { numeric: true }),
    );
};

/** Builds category definitions for the given IDs in display-label order. */
export const getCategoryDefinitions = (
  ids: Iterable<string> = [],
): CategoryDefinition[] => toDefinitions(ids, getCategoryLabel);

/** Builds tag definitions for the given IDs in display-label order. */
export const getTagDefinitions = (
  ids: Iterable<string> = [],
): TagDefinition[] => toDefinitions(ids, getTagLabel);
