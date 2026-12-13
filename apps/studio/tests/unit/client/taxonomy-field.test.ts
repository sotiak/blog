import {
  getCategoryLabel,
  getTagLabel,
  isValidTaxonomyId,
} from "@blog/content";
import { describe, expect, it } from "vitest";
import {
  addTaxonomyValues,
  buildTaxonomyOptions,
  filterTaxonomySuggestions,
  moveHighlight,
  removeTaxonomyValue,
  splitTaxonomyInput,
  validateTaxonomyValue,
} from "../../../src/client/features/taxonomy/taxonomy-logic";
import type { TaxonomySuggestion } from "../../../src/shared/contracts";

const suggestion = (
  value: string,
  count: number,
  label: string = value,
): TaxonomySuggestion => ({ value, label, count });

const suggestions: TaxonomySuggestion[] = [
  suggestion("tech", 12, "Tech"),
  suggestion("scrap-notes", 4, "Scrap Notes"),
  suggestion("typescript", 9, "TypeScript"),
];

describe("taxonomy value rules", () => {
  it("accepts URL-safe values including uppercase and dots", () => {
    for (const value of [
      "tech",
      "scrap-notes",
      "Nix",
      "typescript",
      "v2.release",
      "a_b",
    ]) {
      expect(isValidTaxonomyId(value), value).toBe(true);
    }
  });

  it("rejects spaces, Unicode, leading separators and overlong values", () => {
    for (const value of [
      "My Category",
      "日本語",
      "-leading",
      ".dot",
      "",
      "a".repeat(65),
    ]) {
      expect(isValidTaxonomyId(value), value).toBe(false);
    }
  });

  it("returns a Japanese message for invalid values", () => {
    expect(validateTaxonomyValue("papercraft")).toBeNull();
    expect(validateTaxonomyValue("My Category")).toMatch(/使用できます/);
  });

  it("resolves curated labels and falls back to the raw value", () => {
    expect(getCategoryLabel("tech")).toBe("Tech");
    expect(getCategoryLabel("papercraft")).toBe("papercraft");
    expect(getTagLabel("security")).toBe("セキュリティ");
    expect(getTagLabel("Nix")).toBe("Nix");
  });
});

describe("splitTaxonomyInput", () => {
  it("splits on ASCII and Japanese commas, trims and dedupes", () => {
    expect(splitTaxonomyInput("typescript, astro、typescript, , ")).toEqual([
      "typescript",
      "astro",
    ]);
  });

  it("returns an empty list for blank input", () => {
    expect(splitTaxonomyInput("   ")).toEqual([]);
    expect(splitTaxonomyInput(",、,")).toEqual([]);
  });
});

describe("addTaxonomyValues", () => {
  it("adds new values and silently ignores duplicates", () => {
    const result = addTaxonomyValues(["tech"], "typescript, tech");
    expect(result.error).toBeNull();
    expect(result.added).toEqual(["typescript"]);
    expect(result.values).toEqual(["tech", "typescript"]);
  });

  it("rejects the whole input when one value is invalid", () => {
    const result = addTaxonomyValues(["tech"], "astro, 日本語");
    expect(result.values).toEqual(["tech"]);
    expect(result.added).toEqual([]);
    expect(result.error).toMatch(/「日本語」は使用できません/);
  });

  it("does nothing for blank input", () => {
    const result = addTaxonomyValues(["tech"], "   ");
    expect(result).toEqual({ values: ["tech"], added: [], error: null });
  });

  it("removes one value", () => {
    expect(removeTaxonomyValue(["tech", "astro"], "tech")).toEqual(["astro"]);
  });
});

describe("suggestion filtering", () => {
  it("filters by label or value case-insensitively", () => {
    expect(
      filterTaxonomySuggestions(suggestions, {
        query: "type",
        selected: [],
      }).map((entry) => entry.value),
    ).toEqual(["typescript"]);
    expect(
      filterTaxonomySuggestions(suggestions, {
        query: "SCRAP",
        selected: [],
      }).map((entry) => entry.value),
    ).toEqual(["scrap-notes"]);
  });

  it("excludes already-selected values and respects the limit", () => {
    expect(
      filterTaxonomySuggestions(suggestions, {
        query: "",
        selected: ["tech"],
      }).map((entry) => entry.value),
    ).toEqual(["scrap-notes", "typescript"]);

    expect(
      filterTaxonomySuggestions(suggestions, {
        query: "",
        selected: [],
        limit: 2,
      }),
    ).toHaveLength(2);
  });
});

describe("buildTaxonomyOptions", () => {
  it("offers a new-value option for a valid unlisted query", () => {
    const options = buildTaxonomyOptions(suggestions, "papercraft", []);
    expect(options[0]).toEqual({
      kind: "new",
      value: "papercraft",
      label: "「papercraft」を追加",
      count: null,
    });
    expect(options).toHaveLength(1);
  });

  it("does not offer a new-value option for selected or invalid queries", () => {
    expect(
      buildTaxonomyOptions(suggestions, "tech", ["tech"]).some(
        (option) => option.kind === "new",
      ),
    ).toBe(false);
    expect(
      buildTaxonomyOptions(suggestions, "My Category", []).some(
        (option) => option.kind === "new",
      ),
    ).toBe(false);
    expect(
      buildTaxonomyOptions(suggestions, "a,b", []).some(
        (option) => option.kind === "new",
      ),
    ).toBe(false);
  });

  it("shows observed values with their counts", () => {
    const options = buildTaxonomyOptions(suggestions, "", []);
    expect(options[0]).toMatchObject({
      value: "tech",
      label: "Tech",
      count: 12,
    });
  });
});

describe("searchable select options", () => {
  it("filters labels and values case-insensitively", () => {
    expect(
      filterTaxonomySuggestions(suggestions, {
        query: "TYPE",
        selected: [],
      }).map((entry) => entry.value),
    ).toEqual(["typescript"]);
    expect(
      filterTaxonomySuggestions(suggestions, {
        query: "scrap",
        selected: [],
      }).map((entry) => entry.value),
    ).toEqual(["scrap-notes"]);
  });

  it("returns no options for an unmatched invalid query", () => {
    expect(buildTaxonomyOptions(suggestions, "日本語", [])).toHaveLength(0);
    expect(buildTaxonomyOptions([], "", [])).toHaveLength(0);
  });

  it("keeps usage counts for suggestions and removes selected values", () => {
    const options = buildTaxonomyOptions(suggestions, "", ["tech"]);
    expect(options.map((option) => option.value)).toEqual([
      "scrap-notes",
      "typescript",
    ]);
    expect(options[0]?.count).toBe(4);
  });

  it("offers a custom add option for a new valid query", () => {
    const options = buildTaxonomyOptions(suggestions, "astro", ["tech"]);
    expect(options[0]).toMatchObject({
      kind: "new",
      value: "astro",
      label: "「astro」を追加",
    });
  });
});

describe("moveHighlight", () => {
  it("wraps in both directions", () => {
    expect(moveHighlight(0, 1, 3)).toBe(1);
    expect(moveHighlight(2, 1, 3)).toBe(0);
    expect(moveHighlight(0, -1, 3)).toBe(2);
  });

  it("returns -1 for an empty list", () => {
    expect(moveHighlight(0, 1, 0)).toBe(-1);
  });
});
