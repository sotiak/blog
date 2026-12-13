import { isValidTaxonomyId, MAX_TAXONOMY_ID_LENGTH } from "@blog/content";
import type { TaxonomySuggestion } from "../../../shared/contracts";

/**
 * Pure helpers for the open-ended taxonomy chip input.
 *
 * Categories and tags are author-defined values that become URL segments, so
 * input validation is shared by the frontmatter form and the new-draft dialog.
 */

/** Maximum number of suggestions shown in the popup. */
export const MAX_VISIBLE_SUGGESTIONS = 8;

/** Maximum number of tags accepted by the post schema. */
export const MAX_TAGS = 50;

/** Maximum number of categories is not limited by the schema. */

/** One option in the suggestion popup. */
export type TaxonomyOption = {
  kind: "suggestion" | "new";
  value: string;
  label: string;
  /** Usage count for observed values; `null` for a new free-text value. */
  count: number | null;
};

/** Splits free text on commas (ASCII and Japanese), trimming and deduping. */
export const splitTaxonomyInput = (raw: string): string[] => {
  const unique = new Set<string>();
  for (const part of raw.split(/[,、]/)) {
    const value = part.trim();
    if (value.length > 0) unique.add(value);
  }

  return [...unique];
};

/** Returns a Japanese validation message, or `null` when the value is valid. */
export const validateTaxonomyValue = (value: string): string | null => {
  if (isValidTaxonomyId(value)) return null;

  return `英数字・「.」「_」「-」のみ使用できます（${MAX_TAXONOMY_ID_LENGTH} 文字以内）。`;
};

export type AddTaxonomyValuesResult = {
  values: string[];
  added: string[];
  error: string | null;
};

/**
 * Adds comma/Enter separated input to the selected values.
 *
 * Invalid values reject the whole input so a typo in a pasted list is visible
 * instead of being silently dropped. Duplicates are ignored.
 */
export const addTaxonomyValues = (
  selected: readonly string[],
  raw: string,
): AddTaxonomyValuesResult => {
  const parsed = splitTaxonomyInput(raw);
  if (parsed.length === 0) {
    return { values: [...selected], added: [], error: null };
  }

  for (const value of parsed) {
    const error = validateTaxonomyValue(value);
    if (error) {
      return {
        values: [...selected],
        added: [],
        error: `「${value}」は使用できません。${error}`,
      };
    }
  }

  const existing = new Set(selected);
  const added = parsed.filter((value) => {
    if (existing.has(value)) return false;
    existing.add(value);
    return true;
  });

  return { values: [...selected, ...added], added, error: null };
};

/** Removes one selected value. */
export const removeTaxonomyValue = (
  selected: readonly string[],
  value: string,
): string[] => selected.filter((entry) => entry !== value);

/** Filters suggestions by query and hides already-selected values. */
export const filterTaxonomySuggestions = (
  suggestions: readonly TaxonomySuggestion[],
  options: {
    query: string;
    selected: readonly string[];
    limit?: number;
  },
): TaxonomySuggestion[] => {
  const normalized = options.query.trim().toLowerCase();
  const selected = new Set(options.selected);
  const limit = options.limit ?? MAX_VISIBLE_SUGGESTIONS;

  return suggestions
    .filter((suggestion) => {
      if (selected.has(suggestion.value)) return false;
      if (normalized.length === 0) return true;
      return (
        suggestion.label.toLowerCase().includes(normalized) ||
        suggestion.value.toLowerCase().includes(normalized)
      );
    })
    .slice(0, limit);
};

/**
 * Builds the popup options for the current query.
 *
 * A valid, not-yet-known query is offered as a "new value" option first so
 * free-text entry is discoverable and Enter has an obvious target.
 */
export const buildTaxonomyOptions = (
  suggestions: readonly TaxonomySuggestion[],
  query: string,
  selected: readonly string[],
  limit: number = MAX_VISIBLE_SUGGESTIONS,
): TaxonomyOption[] => {
  const filtered = filterTaxonomySuggestions(suggestions, {
    query,
    selected,
    limit,
  });
  const options: TaxonomyOption[] = filtered.map((suggestion) => ({
    kind: "suggestion",
    value: suggestion.value,
    label: suggestion.label,
    count: suggestion.count,
  }));

  const trimmed = query.trim();
  const isSingleValue = !trimmed.includes(",") && !trimmed.includes("、");
  if (
    trimmed.length > 0 &&
    isSingleValue &&
    isValidTaxonomyId(trimmed) &&
    !selected.includes(trimmed) &&
    !filtered.some((suggestion) => suggestion.value === trimmed)
  ) {
    options.unshift({
      kind: "new",
      value: trimmed,
      label: `「${trimmed}」を追加`,
      count: null,
    });
  }

  return options.slice(0, limit);
};

/** Moves the highlighted option index with wrapping. */
export const moveHighlight = (
  current: number,
  delta: number,
  length: number,
): number => {
  if (length <= 0) return -1;
  return (current + delta + length) % length;
};
