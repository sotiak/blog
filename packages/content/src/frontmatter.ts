import { parseDocument, stringify as stringifyYaml } from "yaml";
import {
  postSchema,
  type PostFrontmatter,
  type SerializedPostFrontmatter,
} from "./schema";

/**
 * Frontmatter parsing and generation.
 *
 * Markdown is the source of truth, so parsing must be lossless for the body
 * and validation must reuse the shared `postSchema`. Generation uses a fixed
 * key order so diffs stay readable.
 */

/** Frontmatter delimiter line. */
export const FRONTMATTER_DELIMITER = "---";

/** Canonical frontmatter key order. */
export const FRONTMATTER_KEY_ORDER = [
  "title",
  "description",
  "created",
  "draft",
  "id",
  "categories",
  "tags",
] as const;

/** A successful result of a parsing or generation operation. */
export type Ok<T> = { ok: true; value: T };

/** A failed result with a human-readable reason. */
export type Err = { ok: false; error: string };

/** Result type used by parsing and generation helpers. */
export type Result<T> = Ok<T> | Err;

/** A post source split into validated frontmatter and untouched body. */
export type ParsedPostSource = {
  frontmatter: PostFrontmatter;
  body: string;
  rawFrontmatter: string;
};

const frontmatterPattern = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Splits a Markdown source into raw frontmatter text and body. */
export const splitPostSource = (
  source: string,
): { rawFrontmatter: string; body: string } | undefined => {
  const match = frontmatterPattern.exec(source);
  if (!match) {
    return undefined;
  }

  const rawFrontmatter = match[1];
  if (rawFrontmatter === undefined) {
    return undefined;
  }

  return {
    rawFrontmatter,
    body: source.slice(match[0].length),
  };
};

/** Formats Zod issues into a single readable error message. */
const formatIssues = (
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): string =>
  issues
    .map((issue) => {
      const path = issue.path
        .map((part) =>
          typeof part === "symbol" ? part.toString() : String(part),
        )
        .join(".");
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");

/** Validates unknown frontmatter data with the shared post schema. */
export const validateFrontmatter = (
  input: unknown,
): Result<PostFrontmatter> => {
  const parsed = postSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid frontmatter: ${formatIssues(parsed.error.issues)}`,
    };
  }

  return { ok: true, value: parsed.data };
};

/**
 * Parses YAML frontmatter into a validated frontmatter object.
 *
 * The body is not inspected here; callers that need a whole Markdown file
 * should use `parsePostSource`.
 */
export const parseFrontmatter = (
  rawFrontmatter: string,
): Result<PostFrontmatter> => {
  let data: unknown;
  try {
    const document = parseDocument(rawFrontmatter, { prettyErrors: true });
    if (document.errors.length > 0) {
      return {
        ok: false,
        error: `Invalid frontmatter YAML: ${document.errors.map((error) => error.message).join("; ")}`,
      };
    }

    data = document.toJS({ maxAliasCount: 100 });
  } catch (error) {
    return {
      ok: false,
      error: `Invalid frontmatter YAML: ${error instanceof Error ? error.message : "unknown error"}`,
    };
  }

  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return {
      ok: false,
      error: "Invalid frontmatter: expected a YAML mapping.",
    };
  }

  return validateFrontmatter(data);
};

/** Parses a complete post Markdown source. */
export const parsePostSource = (source: string): Result<ParsedPostSource> => {
  const split = splitPostSource(source);
  if (!split) {
    return {
      ok: false,
      error:
        "Missing frontmatter block. Expected the file to start with `---`.",
    };
  }

  const frontmatter = parseFrontmatter(split.rawFrontmatter);
  if (!frontmatter.ok) {
    return frontmatter;
  }

  return {
    ok: true,
    value: {
      frontmatter: frontmatter.value,
      body: split.body,
      rawFrontmatter: split.rawFrontmatter,
    },
  };
};

/**
 * Converts parsed frontmatter into its JSON/API representation.
 *
 * Dates become ISO strings so the object can be stored as a JSON string in D1
 * and sent over HTTP without lossy conversions.
 */
export const toSerializedFrontmatter = (
  frontmatter: PostFrontmatter,
): SerializedPostFrontmatter => ({
  title: frontmatter.title,
  description: frontmatter.description,
  created: frontmatter.created.toISOString(),
  draft: frontmatter.draft,
  id: frontmatter.id,
  categories: [...frontmatter.categories],
  tags: [...frontmatter.tags],
});

/** Orders frontmatter keys canonically, dropping unknown keys. */
const orderSerializedFrontmatter = (
  frontmatter: SerializedPostFrontmatter,
): SerializedPostFrontmatter => ({
  title: frontmatter.title,
  description: frontmatter.description,
  created: frontmatter.created,
  draft: frontmatter.draft,
  id: frontmatter.id,
  categories: [...frontmatter.categories],
  tags: [...frontmatter.tags],
});

/** Serializes frontmatter to YAML without delimiters. */
export const serializeFrontmatter = (
  frontmatter: SerializedPostFrontmatter,
): string =>
  stringifyYaml(orderSerializedFrontmatter(frontmatter), {
    lineWidth: 0,
    defaultKeyType: "PLAIN",
    defaultStringType: "PLAIN",
  }).trimEnd();

/** Serializes parsed frontmatter back to YAML without delimiters. */
export const serializePostFrontmatter = (
  frontmatter: PostFrontmatter,
): string => serializeFrontmatter(toSerializedFrontmatter(frontmatter));

/** Builds a complete Markdown source from frontmatter and a body. */
export const buildPostSource = (input: {
  frontmatter: SerializedPostFrontmatter;
  body: string;
}): string => {
  const normalizedBody = input.body.replace(/^\n+/, "");
  return `${FRONTMATTER_DELIMITER}\n${serializeFrontmatter(input.frontmatter)}\n${FRONTMATTER_DELIMITER}\n${normalizedBody}`;
};

/** Serializes parsed frontmatter into the JSON string stored in D1. */
export const serializeFrontmatterJson = (
  frontmatter: PostFrontmatter,
): string => JSON.stringify(toSerializedFrontmatter(frontmatter));

/** Parses and validates the JSON frontmatter string stored in D1. */
export const parseFrontmatterJson = (json: string): Result<PostFrontmatter> => {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid frontmatter JSON: ${error instanceof Error ? error.message : "unknown error"}`,
    };
  }

  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return {
      ok: false,
      error: "Invalid frontmatter JSON: expected an object.",
    };
  }

  return validateFrontmatter(data);
};
