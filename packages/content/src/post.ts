import {
  buildPostSource,
  serializeFrontmatter,
  type Result,
} from "./frontmatter";
import { buildPostDirName, isValidSlug } from "./paths";
import type { SerializedPostFrontmatter } from "./schema";

/**
 * New post creation.
 *
 * The CLI and Studio both create posts through this module so directory
 * naming, IDs and frontmatter defaults stay identical.
 */

/** Input for creating a new post. */
export type NewPostInput = {
  title: string;
  slug: string;
  /** Creation timestamp. Injected in tests for deterministic output. */
  date?: Date;
  /** Post ID. Injected in tests; defaults to a random UUID. */
  id?: string;
  description?: string;
  draft?: boolean;
  /** Category IDs. Defaults to the first curated category. */
  categories?: string[];
  tags?: string[];
};

/** A new post ready to be written to `content/posts/`. */
export type NewPost = {
  dirName: string;
  frontmatter: SerializedPostFrontmatter;
  markdown: string;
};

const defaultCategory = "tech";

/** Generates a UUID v4 using the Web Crypto API available on Node and Workers. */
export const generatePostId = (): string => globalThis.crypto.randomUUID();

/**
 * Builds a new post.
 *
 * Returns a Result instead of throwing so callers (CLI and HTTP handler) can
 * report validation failures consistently.
 */
export const createPost = (input: NewPostInput): Result<NewPost> => {
  const title = input.title.trim();
  if (title.length === 0) {
    return { ok: false, error: "Title must not be empty." };
  }

  if (!isValidSlug(input.slug)) {
    return {
      ok: false,
      error: `Invalid slug: "${input.slug}". Use lowercase letters, digits and single hyphens.`,
    };
  }

  const date = input.date ?? new Date();
  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: "Invalid post date." };
  }

  const dirName = buildPostDirName(date, input.slug);
  const frontmatter: SerializedPostFrontmatter = {
    title,
    description: input.description?.trim() ?? "",
    created: date.toISOString(),
    draft: input.draft ?? true,
    id: input.id ?? generatePostId(),
    categories:
      input.categories && input.categories.length > 0
        ? [...input.categories]
        : [defaultCategory],
    tags: input.tags ? [...input.tags] : [],
  };

  return {
    ok: true,
    value: {
      dirName,
      frontmatter,
      markdown: buildPostSource({ frontmatter, body: "" }),
    },
  };
};

/** Placeholder values replaced in the Markdown template file. */
export type PostTemplateValues = {
  title: string;
  created: string;
  id: string;
};

/**
 * Renders the checked-in post template.
 *
 * The template keeps `_` prefix so Astro's content glob ignores it. Tokens are
 * replaced literally, then the result is reparsed by the caller.
 */
export const renderPostTemplate = (
  template: string,
  values: PostTemplateValues,
): string =>
  template
    .replaceAll("__TITLE__", values.title)
    .replaceAll("__DATE__", values.created)
    .replaceAll("__ID__", values.id);

/** Returns the frontmatter-only YAML for display in Studio. */
export const renderFrontmatterYaml = (
  frontmatter: SerializedPostFrontmatter,
): string => serializeFrontmatter(frontmatter);
