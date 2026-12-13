/**
 * Content integrity check.
 *
 * Validates every published post directory: frontmatter, unique IDs and URLs,
 * image references, and the checked-in template. Run from `pnpm check` and CI
 * whenever content or the content package changes.
 */

import {
  CONTENT_POSTS_DIR,
  POST_INDEX_FILENAME,
  POST_TEMPLATE_PATH,
  formatDateStamp,
  isSupportedImageFileName,
  isValidPostDirName,
  parsePostDirName,
  parsePostSource,
} from "@blog/content";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const postsRoot = path.join(repositoryRoot, CONTENT_POSTS_DIR);

type Problem = { level: "error" | "warning"; message: string };

const problems: Problem[] = [];

const report = (level: Problem["level"], message: string) => {
  problems.push({ level, message });
};

const imageReferencePattern = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

const listFiles = async (directory: string): Promise<string[]> => {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
};

const relative = (filePath: string): string =>
  path.relative(repositoryRoot, filePath).split(path.sep).join("/");

const seenIds = new Map<string, string>();
const seenUrls = new Map<string, string>();

const validatePost = async (directory: string, dirName: string) => {
  const indexFile = path.join(directory, POST_INDEX_FILENAME);

  let source: string;
  try {
    source = await fs.readFile(indexFile, "utf8");
  } catch {
    report("error", `${relative(directory)}: missing ${POST_INDEX_FILENAME}`);
    return;
  }

  const parsed = parsePostSource(source);
  if (!parsed.ok) {
    report("error", `${relative(indexFile)}: ${parsed.error}`);
    return;
  }

  const { frontmatter, body } = parsed.value;

  const previousId = seenIds.get(frontmatter.id);
  if (previousId) {
    report(
      "error",
      `${relative(indexFile)}: duplicate post id "${frontmatter.id}" (also in ${previousId})`,
    );
  } else {
    seenIds.set(frontmatter.id, relative(indexFile));
  }

  const previousUrl = seenUrls.get(dirName);
  if (previousUrl) {
    report(
      "error",
      `${relative(indexFile)}: duplicate post URL for "${dirName}" (also in ${previousUrl})`,
    );
  } else {
    seenUrls.set(dirName, relative(indexFile));
  }

  if (!isValidPostDirName(dirName)) {
    report("error", `${relative(directory)}: unsafe post directory name`);
  }

  const parsedDirName = parsePostDirName(dirName);
  if (
    parsedDirName &&
    parsedDirName.dateStamp !== formatDateStamp(frontmatter.created)
  ) {
    report(
      "warning",
      `${relative(indexFile)}: directory date ${parsedDirName.dateStamp} does not match created date ${formatDateStamp(frontmatter.created)}`,
    );
  }

  if (frontmatter.draft) {
    report(
      "warning",
      `${relative(indexFile)}: draft post will not be rendered by the Web build`,
    );
  }

  const referencedImages = new Set<string>();
  for (const match of body.matchAll(imageReferencePattern)) {
    const reference = match[1];
    if (!reference) continue;
    if (/^(?:https?:|data:)/.test(reference)) continue;

    const resolved = path.resolve(
      directory,
      decodeURIComponent(reference.replace(/^<|>$/g, "")),
    );
    const relativeToPost = path.relative(directory, resolved);

    if (
      relativeToPost === "" ||
      relativeToPost.startsWith("..") ||
      path.isAbsolute(relativeToPost)
    ) {
      report(
        "error",
        `${relative(indexFile)}: image reference escapes the post directory: ${reference}`,
      );
      continue;
    }

    try {
      await fs.access(resolved);
    } catch {
      report("error", `${relative(indexFile)}: missing image: ${reference}`);
      continue;
    }

    referencedImages.add(relativeToPost.split(path.sep).join("/"));
  }

  const files = await listFiles(directory);
  for (const file of files) {
    const relativeToPost = path
      .relative(directory, file)
      .split(path.sep)
      .join("/");
    if (relativeToPost === POST_INDEX_FILENAME) continue;
    if (relativeToPost === ".gitkeep") continue;

    if (!isSupportedImageFileName(file)) {
      report(
        "error",
        `${relative(file)}: unsupported file in a post directory (allowed: ${POST_INDEX_FILENAME} and images)`,
      );
      continue;
    }

    if (!referencedImages.has(relativeToPost)) {
      report(
        "warning",
        `${relative(file)}: image is not referenced from ${POST_INDEX_FILENAME}`,
      );
    }
  }

  // Reject unknown image extensions referenced from Markdown even when the
  // file exists, so Studio's upload allowlist stays authoritative.
  for (const reference of referencedImages) {
    if (!isSupportedImageFileName(reference)) {
      report(
        "error",
        `${relative(indexFile)}: unsupported image extension referenced: ${reference}`,
      );
    }
  }
};

const validateTemplate = async () => {
  const templateFile = path.join(repositoryRoot, POST_TEMPLATE_PATH);
  let template: string;
  try {
    template = await fs.readFile(templateFile, "utf8");
  } catch {
    report("error", `${POST_TEMPLATE_PATH}: missing post template`);
    return;
  }

  const rendered = template
    .replaceAll("__TITLE__", "Template check")
    .replaceAll("__DATE__", new Date().toISOString())
    .replaceAll("__ID__", "template-check-id");

  const parsed = parsePostSource(rendered);
  if (!parsed.ok) {
    report("error", `${POST_TEMPLATE_PATH}: ${parsed.error}`);
  }
};

const main = async () => {
  await validateTemplate();

  const entries = await fs.readdir(postsRoot, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name.startsWith("_")) continue;

    if (!entry.isDirectory()) {
      report(
        "error",
        `${CONTENT_POSTS_DIR}/${entry.name}: unexpected file (posts must live in directories)`,
      );
      continue;
    }

    await validatePost(path.join(postsRoot, entry.name), entry.name);
  }

  const errors = problems.filter((problem) => problem.level === "error");
  const warnings = problems.filter((problem) => problem.level === "warning");

  for (const problem of problems) {
    const prefix = problem.level === "error" ? "✖" : "⚠";
    console[problem.level === "error" ? "error" : "warn"](
      `${prefix} ${problem.message}`,
    );
  }

  console.log(
    `\nContent check: ${seenIds.size} posts, ${errors.length} errors, ${warnings.length} warnings.`,
  );

  if (errors.length > 0) {
    process.exitCode = 1;
  }
};

await main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
