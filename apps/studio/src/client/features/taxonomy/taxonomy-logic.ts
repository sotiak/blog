import { isValidTaxonomyId, MAX_TAXONOMY_ID_LENGTH } from "@blog/content";
import type { TaxonomySuggestion } from "../../../shared/contracts";

/** Pure helpers for the open-ended category picker. */

/** Maximum number of suggestions shown in the popup. */
const MAX_VISIBLE_SUGGESTIONS = 8;

/** One option in the suggestion popup. */
export type TaxonomyOption = {
  kind: "suggestion" | "new";
  value: string;
  label: string;
  /** Usage count for observed values; `null` for a new free-text value. */
  count: number | null;
};

/** Returns a Japanese validation message, or `null` when the value is valid. */
export const validateTaxonomyValue = (value: string): string | null => {
  if (isValidTaxonomyId(value)) return null;

  return `英数字・「.」「_」「-」のみ使用できます（${MAX_TAXONOMY_ID_LENGTH} 文字以内）。`;
};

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
