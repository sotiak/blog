import { describe, expect, it } from "vitest";
import {
  postSchema,
  serializedFrontmatterSchema,
  taxonomyIdSchema,
  type SerializedFrontmatter,
} from "./schema";

/** The valid frontmatter without its category, for missing-field tests. */
const withoutCategory = (
  frontmatter: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(frontmatter).filter(([key]) => key !== "category"),
  );

const validFrontmatter = {
  title: "Example",
  description: "",
  created: "2026-12-11T00:00:00Z",
  draft: false,
  id: "01J8RCDZ00264V21QGG4B6AYFB",
  category: "journal",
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

  it("defaults draft to true", () => {
    const withoutOptional = {
      title: validFrontmatter.title,
      description: validFrontmatter.description,
      created: validFrontmatter.created,
      id: validFrontmatter.id,
      category: validFrontmatter.category,
    };
    const parsed = postSchema.parse(withoutOptional);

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
    expect(() =>
      postSchema.parse({
        ...validFrontmatter,
        category: undefined,
        categories: ["journal"],
      }),
    ).toThrow();
  });

  it("accepts arbitrary URL-safe categories", () => {
    expect(
      postSchema.parse({ ...validFrontmatter, category: "diary" }).category,
    ).toBe("diary");
    expect(
      postSchema.parse({ ...validFrontmatter, category: "book-review" })
        .category,
    ).toBe("book-review");
  });

  it("rejects values that are not URL-safe", () => {
    expect(() =>
      postSchema.parse({ ...validFrontmatter, category: "hello world" }),
    ).toThrow("URL-safe characters");
    expect(() =>
      postSchema.parse({ ...validFrontmatter, category: "" }),
    ).toThrow("URL-safe characters");
  });

  it("requires exactly one category", () => {
    expect(() => postSchema.parse(withoutCategory(validFrontmatter))).toThrow();
  });

  it("rejects an invalid date", () => {
    expect(() =>
      postSchema.parse({ ...validFrontmatter, created: "not-a-date" }),
    ).toThrow();
  });
});

describe("taxonomyIdSchema", () => {
  it("accepts URL-safe category identifiers", () => {
    expect(taxonomyIdSchema.parse("book-review")).toBe("book-review");
    expect(taxonomyIdSchema.parse("Nix")).toBe("Nix");
  });

  it("rejects whitespace, Unicode and empty values", () => {
    expect(taxonomyIdSchema.safeParse("hello world").success).toBe(false);
    expect(taxonomyIdSchema.safeParse("日記").success).toBe(false);
    expect(taxonomyIdSchema.safeParse("").success).toBe(false);
  });
});

describe("serializedFrontmatterSchema", () => {
  it("validates the JSON transport shape and keeps created as a string", () => {
    const parsed: SerializedFrontmatter =
      serializedFrontmatterSchema.parse(validFrontmatter);

    expect(parsed).toEqual(validFrontmatter);
    expect(parsed.created).toBe("2026-12-11T00:00:00Z");
  });

  it("rejects the removed categories array", () => {
    expect(
      serializedFrontmatterSchema.safeParse({
        ...withoutCategory(validFrontmatter),
        categories: ["tech"],
      }).success,
    ).toBe(false);
  });

  it("rejects non-URL-safe category values", () => {
    expect(
      serializedFrontmatterSchema.safeParse({
        ...validFrontmatter,
        category: "hello world",
      }).success,
    ).toBe(false);
    expect(
      serializedFrontmatterSchema.safeParse({
        ...validFrontmatter,
        category: "",
      }).success,
    ).toBe(false);
  });

  it("enforces the field length rules", () => {
    const invalid = [
      { title: "" },
      { title: "a".repeat(201) },
      { description: "a".repeat(2001) },
      { id: "" },
      { id: "a".repeat(201) },
    ];

    for (const overrides of invalid) {
      expect(
        serializedFrontmatterSchema.safeParse({
          ...validFrontmatter,
          ...overrides,
        }).success,
        JSON.stringify(overrides),
      ).toBe(false);
    }
  });

  it("requires a draft flag and an ISO 8601 created timestamp", () => {
    expect(
      serializedFrontmatterSchema.safeParse({
        ...validFrontmatter,
        draft: undefined,
      }).success,
    ).toBe(false);

    expect(
      serializedFrontmatterSchema.safeParse({
        ...validFrontmatter,
        created: "not-a-date",
      }).success,
    ).toBe(false);
  });

  it("rejects unknown keys instead of silently ignoring typos", () => {
    expect(
      serializedFrontmatterSchema.safeParse({
        ...validFrontmatter,
        descripton: "typo",
      }).success,
    ).toBe(false);
  });
});
