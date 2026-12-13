import { describe, expect, it } from "vitest";
import {
  createDraftRequestSchema,
  serializedFrontmatterSchema,
} from "./contracts";

/** The valid frontmatter without its category, for missing-field tests. */
const withoutCategory = (
  frontmatter: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(frontmatter).filter(([key]) => key !== "category"),
  );

const storedFrontmatter = {
  title: "Example",
  description: "",
  created: "2026-12-11T00:00:00Z",
  draft: false,
  id: "01J8RCDZ00264V21QGG4B6AYFB",
  category: "journal",
};

describe("serializedFrontmatterSchema", () => {
  it("accepts the single-category shape", () => {
    const parsed = serializedFrontmatterSchema.parse(storedFrontmatter);
    expect(parsed.category).toBe("journal");
  });

  it("requires the category field", () => {
    expect(
      serializedFrontmatterSchema.safeParse(withoutCategory(storedFrontmatter))
        .success,
    ).toBe(false);
  });

  it("rejects the removed categories array", () => {
    expect(
      serializedFrontmatterSchema.safeParse({
        ...withoutCategory(storedFrontmatter),
        categories: ["tech"],
      }).success,
    ).toBe(false);
  });
});

describe("createDraftRequestSchema", () => {
  it("defaults the category to tech", () => {
    const parsed = createDraftRequestSchema.parse({
      title: "Hello",
      slug: "hello",
    });

    expect(parsed.category).toBe("tech");
    expect(parsed.description).toBe("");
    expect(parsed.markdown).toBe("");
  });

  it("accepts an explicit category", () => {
    expect(
      createDraftRequestSchema.parse({
        title: "Hello",
        slug: "hello",
        category: "journal",
      }).category,
    ).toBe("journal");
  });

  it("rejects an invalid category", () => {
    expect(
      createDraftRequestSchema.safeParse({
        title: "Hello",
        slug: "hello",
        category: "not a category",
      }).success,
    ).toBe(false);
  });
});
