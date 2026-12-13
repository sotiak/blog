import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parsePostSource } from "../src/frontmatter";
import {
  POST_INDEX_FILENAME,
  POST_TEMPLATE_PATH,
  isSupportedImageFileName,
  isValidPostDirName,
} from "../src/paths";
import { renderPostTemplate } from "../src/post";

/**
 * Content integrity tests for the posts checked into this repository.
 *
 * These guard the same invariants Astro relies on (valid frontmatter, safe URL
 * segments, existing images) without needing a Web build, so a content mistake
 * fails `pnpm test` before it reaches a deploy.
 */

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const postsRoot = path.join(repositoryRoot, "content/posts");

const postDirs = fs
  .readdirSync(postsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
  .map((entry) => entry.name)
  .sort();

const imageReferencePattern = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

const listFiles = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(entryPath) : [entryPath];
  });

const readPost = (dirName: string) => {
  const directory = path.join(postsRoot, dirName);
  const parsed = parsePostSource(
    fs.readFileSync(path.join(directory, POST_INDEX_FILENAME), "utf8"),
  );

  if (!parsed.ok) {
    throw new Error(`${dirName}: ${parsed.error}`);
  }

  return { directory, ...parsed.value };
};

describe("checked-in posts", () => {
  it("contains posts", () => {
    expect(postDirs.length).toBeGreaterThan(0);
  });

  describe.each(postDirs)("%s", (dirName) => {
    const directory = path.join(postsRoot, dirName);
    const indexPath = path.join(directory, POST_INDEX_FILENAME);

    it("has a safe directory name", () => {
      expect(isValidPostDirName(dirName)).toBe(true);
    });

    it("has valid frontmatter and assets", () => {
      expect(
        fs.existsSync(indexPath),
        `${dirName}: missing ${POST_INDEX_FILENAME}`,
      ).toBe(true);
      if (!fs.existsSync(indexPath)) return;

      const { body } = readPost(dirName);

      for (const match of body.matchAll(imageReferencePattern)) {
        const reference = match[1];
        if (!reference || /^(?:https?:|data:)/.test(reference)) continue;

        const decoded = decodeURIComponent(reference.replace(/^<|>$/g, ""));
        const resolved = path.resolve(directory, decoded);
        const relativeToPost = path.relative(directory, resolved);

        expect(
          relativeToPost.startsWith("..") || path.isAbsolute(relativeToPost),
          `${dirName}: image reference escapes the post directory: ${reference}`,
        ).toBe(false);
        expect(
          fs.existsSync(resolved),
          `${dirName}: missing image: ${reference}`,
        ).toBe(true);
        expect(
          isSupportedImageFileName(decoded),
          `${dirName}: unsupported image extension: ${reference}`,
        ).toBe(true);
      }

      for (const file of listFiles(directory)) {
        const relativeToPost = path
          .relative(directory, file)
          .split(path.sep)
          .join("/");

        if (
          relativeToPost === POST_INDEX_FILENAME ||
          relativeToPost === ".gitkeep"
        ) {
          continue;
        }

        expect(
          isSupportedImageFileName(file),
          `${dirName}: unsupported file in a post directory: ${relativeToPost}`,
        ).toBe(true);
      }
    });
  });

  it("uses unique post IDs", () => {
    const seen = new Map<string, string>();

    for (const dirName of postDirs) {
      const post = (() => {
        try {
          return readPost(dirName);
        } catch {
          // The per-post tests report invalid or missing files.
          return undefined;
        }
      })();

      if (!post) continue;

      const { id } = post.frontmatter;
      const previous = seen.get(id);
      expect(
        previous,
        `${dirName}: duplicate post id "${id}" (also in ${previous})`,
      ).toBeUndefined();
      seen.set(id, dirName);
    }
  });

  it("has a parseable post template", () => {
    const template = fs.readFileSync(
      path.join(repositoryRoot, POST_TEMPLATE_PATH),
      "utf8",
    );
    const parsed = parsePostSource(
      renderPostTemplate(template, {
        title: "Template check",
        created: new Date().toISOString(),
        id: "template-check-id",
      }),
    );

    if (!parsed.ok) {
      throw new Error(`${POST_TEMPLATE_PATH}: ${parsed.error}`);
    }
  });
});
