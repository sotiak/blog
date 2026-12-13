import { describe, expect, it } from "vitest";
import {
  CATEGORY_LABELS,
  getCategoryDefinitions,
  getCategoryLabel,
  isValidTaxonomyId,
} from "./taxonomy";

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

  it("builds definitions only for observed IDs", () => {
    const categories = getCategoryDefinitions(["tech", "scrap-notes", "tech"]);
    expect(categories).toHaveLength(2);
    expect(categories.find((category) => category.id === "tech")).toEqual({
      id: "tech",
      label: "Tech",
    });
    expect(
      categories.find((category) => category.id === "scrap-notes"),
    ).toEqual({ id: "scrap-notes", label: "Scrap Notes" });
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
