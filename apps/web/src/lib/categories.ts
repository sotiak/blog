import {
  getCategoryDefinitions,
  getCategoryLabel,
  type CategoryDefinition,
} from "@blog/content";
import { getPublishedPosts, type Post } from "./posts";

/** URL prefix shared by the category index and entry pages. */
export const CATEGORY_PATH = "/categories";

/** Lowercase label used in titles such as `category: Tech`. */
export const CATEGORY_TITLE = "category";

/** Capitalized label used in headings. */
export const CATEGORY_PLURAL = "Categories";

/** Description used for the category index page. */
export const CATEGORY_INDEX_DESCRIPTION = "A list of all categories";

/** Description used for one category's entry page. */
export const categoryEntryDescription = (label: string): string =>
  `Posts in category ${label}`;

export type CategorySummary = CategoryDefinition & { count: number };

/** Builds the labelled, counted list shown on `/categories`. */
export const getCategorySummaries = async (): Promise<CategorySummary[]> => {
  const counts = new Map<string, number>();

  for (const post of await getPublishedPosts()) {
    for (const id of post.data.categories) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  return getCategoryDefinitions(counts.keys()).map((definition) => ({
    ...definition,
    count: counts.get(definition.id) ?? 0,
  }));
};

/** Returns the display label and published posts for one category. */
export const getCategoryEntries = async (
  id: string,
): Promise<{ label: string; posts: Post[] }> => {
  const posts = (await getPublishedPosts()).filter((post) =>
    post.data.categories.includes(id),
  );

  return { label: getCategoryLabel(id), posts };
};

/** Static paths for `/categories/[...slug]`. */
export const getCategoryStaticPaths = async () =>
  (await getCategorySummaries()).map(({ id }) => ({
    params: { slug: id },
  }));
