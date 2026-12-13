import { describe, expect, it } from "vitest";
import {
  CATEGORY_LABELS,
  countCategories,
  getCategoryDefinitions,
  getCategoryLabel,
  isValidTaxonomyId,
} from "./taxonomy";

describe("taxonomy", () => {
  it("validates URL-safe identifiers", () => {
    expect(isValidTaxonomyId("tech")).toBe(true);
    expect(isValidTaxonomyId("journal")).toBe(true);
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
    expect(getCategoryLabel("journal")).toBe("Journal");
    expect(getCategoryLabel("diary")).toBe("diary");
    expect(Object.keys(CATEGORY_LABELS)).toEqual(["tech", "journal"]);
  });

  it("builds definitions only for observed IDs", () => {
    const categories = getCategoryDefinitions(["tech", "journal", "tech"]);
    expect(categories).toHaveLength(2);
    expect(categories.find((category) => category.id === "tech")).toEqual({
      id: "tech",
      label: "Tech",
    });
    expect(categories.find((category) => category.id === "journal")).toEqual({
      id: "journal",
      label: "Journal",
    });
  });

  it("sorts definitions by display label", () => {
    const categories = getCategoryDefinitions(["zeta", "alpha"]);
    expect(categories.map((category) => category.id)).toEqual([
      "alpha",
      "zeta",
    ]);
  });

  it("ignores invalid identifiers when building definitions", () => {
    expect(getCategoryDefinitions(["tech", "invalid value"])).toEqual([
      { id: "tech", label: "Tech" },
    ]);
    expect(getCategoryDefinitions()).toEqual([]);
  });
});

describe("category counts", () => {
  it("counts one category per post", () => {
    const counts = countCategories(["tech", "journal", "tech", "tech"]);

    expect(counts.get("tech")).toBe(3);
    expect(counts.get("journal")).toBe(1);
    expect(counts.size).toBe(2);
  });

  it("ignores invalid identifiers", () => {
    expect(countCategories(["tech", "invalid value"])).toEqual(
      new Map([["tech", 1]]),
    );
    expect(countCategories([])).toEqual(new Map());
  });
});
