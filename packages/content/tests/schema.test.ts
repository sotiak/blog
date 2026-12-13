import { describe, expect, it } from "vitest";
import { postSchema } from "../src/schema";

const validFrontmatter = {
  title: "Example",
  description: "",
  created: "2026-12-11T00:00:00Z",
  draft: false,
  id: "01J8RCDZ00264V21QGG4B6AYFB",
  categories: ["scrap-notes"],
  tags: ["random"],
};

describe("postSchema", () => {
  it("parses and coerces a valid frontmatter object", () => {
    const parsed = postSchema.parse(validFrontmatter);

    expect(parsed.created).toBeInstanceOf(Date);
    expect(parsed.created.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(parsed.draft).toBe(false);
    expect(parsed).toEqual({
      ...validFrontmatter,
      created: new Date("2026-12-11T00:00:00Z"),
    });
  });

  it("defaults missing tags to an empty array and draft to true", () => {
    const withoutOptional = {
      title: validFrontmatter.title,
      description: validFrontmatter.description,
      created: validFrontmatter.created,
      id: validFrontmatter.id,
      categories: validFrontmatter.categories,
    };
    const parsed = postSchema.parse(withoutOptional);

    expect(parsed.tags).toEqual([]);
    expect(parsed.draft).toBe(true);
  });

  it("accepts legacy external IDs", () => {
    expect(
      postSchema.parse({ ...validFrontmatter, id: "external-qiita-1706810" })
        .id,
    ).toBe("external-qiita-1706810");
  });

  it("rejects unknown keys instead of silently ignoring typos", () => {
    expect(() =>
      postSchema.parse({ ...validFrontmatter, descripton: "typo" }),
    ).toThrow();
  });

  it("accepts arbitrary URL-safe categories", () => {
    expect(
      postSchema.parse({ ...validFrontmatter, categories: ["diary"] })
        .categories,
    ).toEqual(["diary"]);
    expect(
      postSchema.parse({ ...validFrontmatter, categories: ["book-review"] })
        .categories,
    ).toEqual(["book-review"]);
  });

  it("rejects categories that are not URL-safe", () => {
    expect(() =>
      postSchema.parse({ ...validFrontmatter, categories: ["hello world"] }),
    ).toThrow("URL-safe characters");
    expect(() =>
      postSchema.parse({ ...validFrontmatter, categories: [""] }),
    ).toThrow("URL-safe characters");
  });

  it("accepts arbitrary URL-safe tags", () => {
    expect(
      postSchema.parse({ ...validFrontmatter, tags: ["Nix", "my-tag", "v1.2"] })
        .tags,
    ).toEqual(["Nix", "my-tag", "v1.2"]);
  });

  it("requires at least one category", () => {
    expect(() =>
      postSchema.parse({ ...validFrontmatter, categories: [] }),
    ).toThrow("At least one category is required.");
  });

  it("rejects duplicate categories and tags", () => {
    expect(() =>
      postSchema.parse({
        ...validFrontmatter,
        categories: ["tech", "tech"],
      }),
    ).toThrow("Duplicate categories are not allowed.");

    expect(() =>
      postSchema.parse({ ...validFrontmatter, tags: ["a", "a"] }),
    ).toThrow("Duplicate tags are not allowed.");
  });

  it("rejects tag values that are not URL-safe", () => {
    expect(() => postSchema.parse({ ...validFrontmatter, tags: [""] })).toThrow(
      "URL-safe characters",
    );
    expect(() =>
      postSchema.parse({ ...validFrontmatter, tags: ["hello world"] }),
    ).toThrow("URL-safe characters");
  });

  it("rejects an invalid date", () => {
    expect(() =>
      postSchema.parse({ ...validFrontmatter, created: "not-a-date" }),
    ).toThrow();
  });
});
