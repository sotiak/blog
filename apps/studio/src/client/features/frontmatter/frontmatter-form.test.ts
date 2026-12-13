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
};

describe("frontmatter form", () => {
  it("converts datetime-local values in both directions", () => {
    const local = toDateTimeLocalValue("2026-12-11T03:04:05.000Z");
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromDateTimeLocalValue(local)).toBe(new Date(local).toISOString());
  });

  it("validates a complete form", () => {
    const values = formValuesFromFrontmatter(frontmatter);
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frontmatter.title).toBe("テスト記事");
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

  it("accepts arbitrary URL-safe categories", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["papercraft"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frontmatter.categories).toEqual(["papercraft"]);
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

  it("rejects duplicate categories", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["tech", "tech"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.categories).toMatch(/重複/);
  });
});
