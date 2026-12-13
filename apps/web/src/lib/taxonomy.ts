import type { TaxonomyDefinition } from "@blog/content";
import {
  getCategoryDefinitions,
  getCategoryLabel,
  getTagDefinitions,
  getTagLabel,
} from "@blog/content";
import { getPublishedPosts, type Post } from "./posts";

/**
 * Category and tag pages share the same URL layout and presentation.
 *
 * Keep everything that differs between the two kinds in `TAXONOMIES` so the
 * page components and routes stay kind-agnostic.
 */
export type TaxonomyKind = "category" | "tag";

type TaxonomyMeta = {
  /** Frontmatter field that stores the IDs. */
  field: "categories" | "tags";
  /** URL prefix shared by the index and entry pages. */
  path: string;
  /** Lowercase label used in titles such as `category: Tech`. */
  title: string;
  /** Capitalized label used in headings and navigation. */
  plural: string;
  indexDescription: string;
  entryDescription: (label: string) => string;
  labelOf: (id: string) => string;
  definitions: (ids: Iterable<string>) => TaxonomyDefinition[];
};

export const TAXONOMIES = {
  category: {
    field: "categories",
    path: "/categories",
    title: "category",
    plural: "Categories",
    indexDescription: "A list of all categories",
    entryDescription: (label: string) => `Posts in category ${label}`,
    labelOf: getCategoryLabel,
    definitions: getCategoryDefinitions,
  },
  tag: {
    field: "tags",
    path: "/tags",
    title: "tag",
    plural: "Tags",
    indexDescription: "A list of all tags",
    entryDescription: (label: string) => `Posts tagged with ${label}`,
    labelOf: getTagLabel,
    definitions: getTagDefinitions,
  },
} as const satisfies Record<TaxonomyKind, TaxonomyMeta>;

export type TaxonomySummary = TaxonomyDefinition & { count: number };

/** Builds the labelled, counted list shown on `/categories` and `/tags`. */
export const getTaxonomySummaries = async (
  kind: TaxonomyKind,
): Promise<TaxonomySummary[]> => {
  const { field, definitions } = TAXONOMIES[kind];
  const counts = new Map<string, number>();

  for (const post of await getPublishedPosts()) {
    for (const id of post.data[field]) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  return definitions(counts.keys()).map((definition) => ({
    ...definition,
    count: counts.get(definition.id) ?? 0,
  }));
};

/** Returns the display label and published posts for one taxonomy value. */
export const getTaxonomyEntries = async (
  kind: TaxonomyKind,
  id: string,
): Promise<{ label: string; posts: Post[] }> => {
  const { field, labelOf } = TAXONOMIES[kind];
  const posts = (await getPublishedPosts()).filter((post) =>
    post.data[field].includes(id),
  );

  return { label: labelOf(id), posts };
};

/** Static paths for `/categories/[...slug]` and `/tags/[...slug]`. */
export const getTaxonomyStaticPaths = async (kind: TaxonomyKind) =>
  (await getTaxonomySummaries(kind)).map(({ id }) => ({
    params: { slug: id },
  }));
