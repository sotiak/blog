import { describe, expect, it } from "vitest";
import {
  CONTENT_POSTS_DIR,
  IMAGE_CONTENT_TYPES,
  POST_IMAGE_CONTENT_TYPES,
  buildPostDirName,
  formatDateStamp,
  getExtension,
  getImageContentType,
  getPostDirPath,
  getPostIndexPath,
  getPostUrlPath,
  isPostContentPath,
  isSupportedImageFileName,
  isValidPostDirName,
  isValidSlug,
  parsePostDirName,
} from "./paths";

describe("post paths", () => {
  it("formats date stamps in UTC", () => {
    expect(formatDateStamp(new Date("2026-01-02T23:30:00Z"))).toBe("20260102");
  });

  it("validates slugs", () => {
    expect(isValidSlug("hello-world")).toBe(true);
    expect(isValidSlug("hello")).toBe(true);
    expect(isValidSlug("")).toBe(false);
    expect(isValidSlug("Hello")).toBe(false);
    expect(isValidSlug("-hello")).toBe(false);
    expect(isValidSlug("hello--world")).toBe(false);
    expect(isValidSlug("hello_world")).toBe(false);
    expect(isValidSlug("a".repeat(81))).toBe(false);
  });

  it("builds new post directory names", () => {
    expect(
      buildPostDirName(new Date("2026-12-11T00:00:00Z"), "hello-world"),
    ).toBe("20261211-hello-world");
    expect(() => buildPostDirName(new Date(), "Bad Slug")).toThrowError(
      "Invalid slug",
    );
    expect(() =>
      buildPostDirName(new Date(Number.NaN), "hello-world"),
    ).toThrowError("Invalid post date");
  });

  it("parses new-style directory names", () => {
    expect(parsePostDirName("20261211-hello-world")).toEqual({
      dateStamp: "20261211",
      slug: "hello-world",
    });
    expect(parsePostDirName("20261311-hello")).toBeUndefined();
    expect(parsePostDirName("ctf4b2021")).toBeUndefined();
  });

  it("accepts legacy directory names but rejects unsafe ones", () => {
    expect(isValidPostDirName("20261211-hello")).toBe(true);
    expect(isValidPostDirName("ctf4b2021")).toBe(true);
    expect(isValidPostDirName("cve-2021-42574")).toBe(true);
    expect(isValidPostDirName("_template")).toBe(false);
    expect(isValidPostDirName(".hidden")).toBe(false);
    expect(isValidPostDirName("../escape")).toBe(false);
    expect(isValidPostDirName("a/b")).toBe(false);
    expect(isValidPostDirName("")).toBe(false);
  });

  it("builds repository-relative paths and URLs", () => {
    expect(getPostDirPath("ctf4b2021")).toBe("content/posts/ctf4b2021");
    expect(getPostIndexPath("ctf4b2021")).toBe(
      "content/posts/ctf4b2021/index.md",
    );
    expect(getPostUrlPath("ctf4b2021")).toBe("/posts/ctf4b2021");
    expect(() => getPostDirPath("../x")).toThrowError("Invalid post directory");
  });

  it("allows Studio to write post Markdown and images only", () => {
    const allowed = [
      "content/posts/20261211-hello/index.md",
      "content/posts/20261211-hello/image.webp",
      "content/posts/ctf4b2021/2021-05-24-23-55-49.png",
      "content/posts/20261223-monitor-light/images/fixed.jpg",
    ];

    for (const path of allowed) {
      expect(isPostContentPath(path), path).toBe(true);
    }

    const denied = [
      "content/posts/_template.md",
      "content/posts/20261211-hello/other.txt",
      "content/posts/20261211-hello/notes.md",
      "content/posts/20261211-hello/nested/index.md",
      "content/posts/20261211-hello/.gitkeep",
      "content/posts/20261211-hello/images/.hidden.png",
      "content/posts/../apps/blog/index.md",
      "content/posts/20261211-hello/../../package.json",
      "apps/blog/index.md",
      "scripts/new.ts",
      "/content/posts/20261211-hello/index.md",
      "content/posts/20261211-hello\\index.md",
      "content/posts",
      "content/posts/20261211-hello/",
      "",
    ];

    for (const path of denied) {
      expect(isPostContentPath(path), path).toBe(false);
    }

    expect(CONTENT_POSTS_DIR).toBe("content/posts");
  });

  it("recognizes supported image uploads", () => {
    expect(isSupportedImageFileName("image.webp")).toBe(true);
    expect(isSupportedImageFileName("IMAGE.PNG")).toBe(true);
    expect(isSupportedImageFileName("image.svg")).toBe(false);
    expect(isSupportedImageFileName("index.md")).toBe(false);
    expect(isSupportedImageFileName("no-extension")).toBe(false);
    expect(getExtension("archive.tar.webp")).toBe(".webp");
    expect(getImageContentType("image.jpeg")).toBe("image/jpeg");
    expect(getImageContentType("image.svg")).toBeUndefined();
  });

  it("derives every extension mapping from the single MIME type list", () => {
    for (const contentType of Object.values(POST_IMAGE_CONTENT_TYPES)) {
      expect(IMAGE_CONTENT_TYPES).toContain(contentType);
    }

    expect(new Set(Object.values(POST_IMAGE_CONTENT_TYPES))).toEqual(
      new Set(IMAGE_CONTENT_TYPES),
    );
  });
});
