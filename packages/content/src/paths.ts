/**
 * Post path and slug rules.
 *
 * Published posts live in `content/posts/<dir>/index.md`. New posts use the
 * `YYYYMMDD-slug` directory format, while legacy posts keep their historical
 * directory names forever: changing an existing directory would change the
 * public URL and image references.
 *
 * These helpers are pure so they can be shared by the CLI, Studio's API and
 * the GitHub write-path allowlist.
 */

/** Repository-relative directory that stores published posts. */
export const CONTENT_POSTS_DIR = "content/posts";

/** Template file used by the `pnpm new` CLI. */
export const POST_TEMPLATE_PATH = `${CONTENT_POSTS_DIR}/_template.md`;

/** File name for a post body inside its directory. */
export const POST_INDEX_FILENAME = "index.md";

/** Template tokens replaced by the CLI. */
export const POST_TEMPLATE_TOKENS = {
  title: "__TITLE__",
  created: "__DATE__",
  id: "__ID__",
} as const;

/** New post directory names: `YYYYMMDD-slug`. */
const postDirNamePattern = /^(\d{4})(\d{2})(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** Slug segment rule for newly created posts. */
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Maximum slug length kept short enough for branch names and URLs. */
export const MAX_SLUG_LENGTH = 80;

/** Image extensions allowed inside a post directory. */
export const POST_IMAGE_EXTENSIONS = [
  ".avif",
  ".gif",
  ".jpeg",
  ".jpg",
  ".png",
  ".webp",
] as const;

/** MIME types accepted for image uploads, in canonical order. */
export const IMAGE_CONTENT_TYPES = [
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

/** A MIME type accepted for image uploads. */
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];

/**
 * MIME types accepted for image uploads, mapped from their extension.
 *
 * This maps two extensions to `image/jpeg` (`.jpg` and `.jpeg`), so it cannot
 * be derived from `IMAGE_CONTENT_TYPES`; the record's value type keeps every
 * entry inside the single accepted list instead.
 */
export const POST_IMAGE_CONTENT_TYPES: Readonly<
  Record<string, ImageContentType>
> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/** Parsed `YYYYMMDD-slug` directory name. */
export type ParsedPostDirName = {
  dateStamp: string;
  slug: string;
};

/** Returns whether a slug is valid for a new post. */
export const isValidSlug = (slug: string): boolean =>
  slug.length > 0 && slug.length <= MAX_SLUG_LENGTH && slugPattern.test(slug);

/** Formats a date (UTC) as `YYYYMMDD`, matching the existing CLI behavior. */
export const formatDateStamp = (date: Date = new Date()): string => {
  const year = date.getUTCFullYear().toString().padStart(4, "0");
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = date.getUTCDate().toString().padStart(2, "0");
  return `${year}${month}${day}`;
};

/** Builds the directory name for a new post. Throws on invalid input. */
export const buildPostDirName = (
  date: Date = new Date(),
  slug: string,
): string => {
  if (!isValidSlug(slug)) {
    throw new Error(
      `Invalid slug: "${slug}". Use lowercase letters, digits and single hyphens.`,
    );
  }

  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid post date.");
  }

  return `${formatDateStamp(date)}-${slug}`;
};

/** Parses a `YYYYMMDD-slug` directory name, returning undefined for legacy names. */
export const parsePostDirName = (
  dirName: string,
): ParsedPostDirName | undefined => {
  const match = postDirNamePattern.exec(dirName);
  if (!match) {
    return undefined;
  }

  const [, year, month, day, slug] = match;
  const dateStamp = `${year}${month}${day}`;
  if (!isValidDateStamp(dateStamp) || !slug) {
    return undefined;
  }

  return { dateStamp, slug };
};

const isValidDateStamp = (dateStamp: string): boolean => {
  const year = Number(dateStamp.slice(0, 4));
  const month = Number(dateStamp.slice(4, 6));
  const day = Number(dateStamp.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

/** Returns whether a string contains ASCII control characters. */
const containsControlCharacter = (value: string): boolean => {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }

  return false;
};

/**
 * Returns whether a directory name is a safe post directory.
 *
 * Legacy posts do not follow the `YYYYMMDD-slug` convention, so the check
 * focuses on safety: a single path segment without traversal, control
 * characters or a leading dot/underscore.
 */
export const isValidPostDirName = (dirName: string): boolean => {
  if (dirName.length === 0 || dirName.length > 200) return false;
  if (dirName.startsWith(".") || dirName.startsWith("_")) return false;
  if (dirName.includes("/") || dirName.includes("\\")) return false;
  if (dirName.includes("..")) return false;
  if (containsControlCharacter(dirName)) return false;

  return /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(dirName);
};

/** Joins validated path segments with forward slashes. */
const joinPath = (...segments: string[]): string => segments.join("/");

/** Returns the repository-relative directory for a post. */
export const getPostDirPath = (dirName: string): string => {
  if (!isValidPostDirName(dirName)) {
    throw new Error(`Invalid post directory name: "${dirName}".`);
  }

  return joinPath(CONTENT_POSTS_DIR, dirName);
};

/** Returns the repository-relative path for a post's Markdown file. */
export const getPostIndexPath = (dirName: string): string =>
  joinPath(getPostDirPath(dirName), POST_INDEX_FILENAME);

/** Returns the public URL path for a post. */
export const getPostUrlPath = (dirName: string): string => {
  if (!isValidPostDirName(dirName)) {
    throw new Error(`Invalid post directory name: "${dirName}".`);
  }

  return `/posts/${dirName}`;
};

/** Returns whether a path segment is a safe single path segment. */
const isSafeSegment = (segment: string): boolean =>
  segment.length > 0 &&
  segment !== "." &&
  segment !== ".." &&
  !segment.startsWith(".") &&
  !segment.includes("\\") &&
  !containsControlCharacter(segment);

/**
 * Returns whether a repository-relative path is a writable post content path.
 *
 * Studio's GitHub integration may only write published-post files. This is a
 * defense-in-depth check: the GitHub App token still has repository-wide
 * `contents` permission, so this predicate must be applied on the server for
 * every file change.
 */
export const isPostContentPath = (path: string): boolean => {
  if (path.length === 0 || path.length > 512) return false;
  if (path.startsWith("/") || path.includes("\\")) return false;
  if (containsControlCharacter(path)) {
    return false;
  }

  const segments = path.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    return false;
  }

  if (segments[0] !== "content" || segments[1] !== "posts") {
    return false;
  }

  // `content/posts/_template.md` and any hidden files are read-only.
  if (segments.length === 3 && segments[2] === "_template.md") {
    return false;
  }

  if (segments.length < 4) {
    return false;
  }

  const dirName = segments[2];
  if (!dirName || !isValidPostDirName(dirName)) {
    return false;
  }

  const fileName = segments.at(-1);
  if (!fileName) {
    return false;
  }

  if (segments.length === 4 && fileName === POST_INDEX_FILENAME) {
    return true;
  }

  if (segments.length === 4 && fileName === ".gitkeep") {
    return false;
  }

  const extension = getExtension(fileName);
  return (
    extension !== undefined &&
    (POST_IMAGE_EXTENSIONS as readonly string[]).includes(extension) &&
    segments.slice(3).every(isSafeSegment)
  );
};

/** Returns the lowercase extension, including the leading dot. */
export const getExtension = (fileName: string): string | undefined => {
  const index = fileName.lastIndexOf(".");
  if (index <= 0) return undefined;
  return fileName.slice(index).toLowerCase();
};

/** Returns whether a file name is an image that Studio may upload. */
export const isSupportedImageFileName = (fileName: string): boolean => {
  const extension = getExtension(fileName);
  return (
    extension !== undefined &&
    (POST_IMAGE_EXTENSIONS as readonly string[]).includes(extension)
  );
};

/** Returns the canonical content type for a supported image file name. */
export const getImageContentType = (fileName: string): string | undefined => {
  const extension = getExtension(fileName);
  return extension === undefined
    ? undefined
    : POST_IMAGE_CONTENT_TYPES[extension];
};
