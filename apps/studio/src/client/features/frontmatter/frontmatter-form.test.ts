import { describe, expect, it } from "vitest";
import type { SerializedFrontmatter } from "../../../shared/contracts";
import {
  formValuesFromFrontmatter,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
  validateFrontmatterForm,
} from "./frontmatter-form";

const frontmatter: SerializedFrontmatter = {
  title: "テスト記事",
  description: "説明",
  created: "2026-12-11T00:00:00.000Z",
  draft: true,
  id: "post-id",
  categories: ["tech"],
  tags: ["typescript"],
};

describe("frontmatter form", () => {
  it("converts datetime-local values in both directions", () => {
    const local = toDateTimeLocalValue("2026-12-11T03:04:05.000Z");
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromDateTimeLocalValue(local)).toBe(new Date(local).toISOString());
  });

  it("keeps tag arrays intact in the form values", () => {
    expect(formValuesFromFrontmatter(frontmatter).tags).toEqual(["typescript"]);
  });

  it("validates a complete form", () => {
    const values = formValuesFromFrontmatter(frontmatter);
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frontmatter.title).toBe("テスト記事");
      expect(result.frontmatter.tags).toEqual(["typescript"]);
    }
  });

  it("rejects an empty title with a Japanese message", () => {
    const values = { ...formValuesFromFrontmatter(frontmatter), title: "" };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.title).toBeTruthy();
      expect(result.errors.title).toMatch(/タイトル/);
    }
  });

  it("requires at least one category", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: [],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.categories).toMatch(/カテゴリ/);
  });

  it("accepts arbitrary URL-safe categories and tags", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["papercraft"],
      tags: ["Nix", "my-tag.v2", "2026-review"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frontmatter.categories).toEqual(["papercraft"]);
      expect(result.frontmatter.tags).toEqual([
        "Nix",
        "my-tag.v2",
        "2026-review",
      ]);
    }
  });

  it("rejects category values that are not URL-safe", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["My Category"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.categories).toMatch(/使用できません/);
    }
  });

  it("rejects tag values that are not URL-safe", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      tags: ["日本語"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.tags).toMatch(/使用できません/);
  });

  it("rejects duplicate categories", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["tech", "tech"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.categories).toMatch(/重複/);
  });

  it("rejects more than 50 tags", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      tags: Array.from({ length: 51 }, (_, index) => `tag-${index}`),
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.tags).toMatch(/50/);
  });
});
