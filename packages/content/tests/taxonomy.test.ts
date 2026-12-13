import { describe, expect, it } from "vitest";
import {
  CATEGORY_LABELS,
  TAG_LABELS,
  getCategoryDefinitions,
  getCategoryLabel,
  getTagDefinitions,
  getTagLabel,
  isValidTaxonomyId,
} from "../src/taxonomy";

describe("taxonomy", () => {
  it("validates URL-safe identifiers", () => {
    expect(isValidTaxonomyId("tech")).toBe(true);
    expect(isValidTaxonomyId("scrap-notes")).toBe(true);
    expect(isValidTaxonomyId("Nix")).toBe(true);
    expect(isValidTaxonomyId("diary_2026")).toBe(true);
    expect(isValidTaxonomyId("v1.2")).toBe(true);
  });

  it("rejects values that cannot be used in a URL segment", () => {
    expect(isValidTaxonomyId("")).toBe(false);
    expect(isValidTaxonomyId("hello world")).toBe(false);
    expect(isValidTaxonomyId("日本語")).toBe(false);
    expect(isValidTaxonomyId("-leading-hyphen")).toBe(false);
    expect(isValidTaxonomyId("a/b")).toBe(false);
    expect(isValidTaxonomyId("a".repeat(65))).toBe(false);
  });

  it("resolves known category labels and falls back to the ID", () => {
    expect(getCategoryLabel("tech")).toBe("Tech");
    expect(getCategoryLabel("scrap-notes")).toBe("Scrap Notes");
    expect(getCategoryLabel("diary")).toBe("diary");
    expect(Object.keys(CATEGORY_LABELS)).toEqual(["tech", "scrap-notes"]);
  });

  it("resolves known tag labels and falls back to the ID", () => {
    expect(getTagLabel("security")).toBe("セキュリティ");
    expect(getTagLabel("custom-tag")).toBe("custom-tag");
    expect(Object.keys(TAG_LABELS)).toContain("typescript");
  });

  it("builds definitions only for observed IDs", () => {
    const tags = getTagDefinitions(["custom-tag", "security", "custom-tag"]);
    expect(tags).toHaveLength(2);
    expect(tags.find((tag) => tag.id === "custom-tag")).toEqual({
      id: "custom-tag",
      label: "custom-tag",
    });
    expect(tags.find((tag) => tag.id === "security")?.label).toBe(
      "セキュリティ",
    );
  });

  it("sorts definitions by display label", () => {
    const tags = getTagDefinitions(["zeta", "alpha"]);
    expect(tags.map((tag) => tag.id)).toEqual(["alpha", "zeta"]);
  });

  it("ignores invalid identifiers when building definitions", () => {
    expect(getCategoryDefinitions(["tech", "invalid value"])).toEqual([
      { id: "tech", label: "Tech" },
    ]);
    expect(getCategoryDefinitions()).toEqual([]);
  });
});
