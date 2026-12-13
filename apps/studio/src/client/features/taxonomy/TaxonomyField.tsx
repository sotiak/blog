import { Combobox } from "@base-ui/react/combobox";
import { ChevronDown, Plus } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import type { TaxonomySuggestion } from "../../../shared/contracts";
import menuStyles from "../../components/ui/menu.module.css";
import { PopupSurface } from "../../components/ui/popup-surface";
import {
  addTaxonomyValues,
  buildTaxonomyOptions,
  type TaxonomyOption,
} from "./taxonomy-logic";
import styles from "./taxonomy.module.css";
import { taxonomyColor } from "./TaxonomyLabel";

/** Searchable multi-select for open-ended categories and tags (Base UI). */
export type TaxonomyFieldProps = {
  label: string;
  values: readonly string[];
  suggestions: readonly TaxonomySuggestion[];
  onChange: (values: string[]) => void;
  labelFor: (value: string) => string;
  disabled?: boolean;
  error?: string | null;
  required?: boolean;
  /** Hide the field label when a section heading already provides it. */
  showLabel?: boolean;
};

const sameOption = (a: TaxonomyOption, b: TaxonomyOption) =>
  a.value === b.value;

export const TaxonomyField = ({
  label,
  values,
  suggestions,
  onChange,
  labelFor,
  disabled = false,
  error = null,
  required = false,
  showLabel = true,
}: TaxonomyFieldProps) => {
  const [query, setQuery] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const listId = useId();

  const counts = useMemo(
    () => new Map(suggestions.map((item) => [item.value, item.count])),
    [suggestions],
  );
  const selectedItems = useMemo<TaxonomyOption[]>(
    () =>
      values.map((value) => ({
        kind: "suggestion",
        value,
        label: labelFor(value),
        count: counts.get(value) ?? null,
      })),
    [counts, labelFor, values],
  );
  const availableItems = useMemo(
    () =>
      buildTaxonomyOptions(suggestions, query, values).filter(
        (option) => !values.includes(option.value),
      ),
    [query, suggestions, values],
  );
  const items = useMemo(
    () => [...selectedItems, ...availableItems],
    [availableItems, selectedItems],
  );
  const shownError = error ?? inputError;

  const commitSelection = useCallback(
    (next: TaxonomyOption[]) => {
      const added = next.filter((item) => !values.includes(item.value));
      if (added.length === 0) {
        onChange(next.map((item) => item.value));
        return;
      }
      let current = [...values];
      for (const item of added) {
        const result = addTaxonomyValues(current, item.value);
        if (result.error !== null) {
          setInputError(result.error);
          return;
        }
        setInputError(null);
        current = result.values;
      }
      onChange(current);
      setQuery("");
    },
    [onChange, values],
  );

  return (
    <div className="flex flex-col gap-1">
      {showLabel ? (
        <span className="text-muted text-xs font-medium" id={`${listId}-label`}>
          {label}
          {required ? (
            <span className="text-danger" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </span>
      ) : null}

      <Combobox.Root
        multiple
        items={items}
        filteredItems={items}
        filter={null}
        value={selectedItems}
        onValueChange={(next: TaxonomyOption[]) => commitSelection(next)}
        itemToStringLabel={(item: TaxonomyOption) => item.label}
        isItemEqualToValue={sameOption}
        inputValue={query}
        onInputValueChange={(next: string) => {
          setQuery(next);
          setInputError(null);
        }}
      >
        <Combobox.Chips
          className={styles.trigger}
          data-invalid={shownError !== null || undefined}
          data-disabled={disabled || undefined}
        >
          {selectedItems.map((item) => (
            <Combobox.Chip
              key={item.value}
              className={styles.chip}
              aria-label={item.label}
            >
              <span
                aria-hidden="true"
                className={styles.chipDot}
                style={{ backgroundColor: taxonomyColor(item.value) }}
              />
              <span className={styles.chipLabel}>{item.label}</span>
              <Combobox.ChipRemove
                className={styles.chipRemove}
                aria-label={`「${item.value}」を削除`}
                aria-description={`${label}から${item.label}を削除`}
                disabled={disabled}
              >
                ✕
              </Combobox.ChipRemove>
            </Combobox.Chip>
          ))}
          <Combobox.Input
            aria-label={`${label}を検索`}
            className={styles.searchInput}
            placeholder={values.length === 0 ? `${label}を検索…` : undefined}
            disabled={disabled}
          />
          <ChevronDown
            aria-hidden="true"
            className={`size-3.5 ${styles.chevron}`}
          />
        </Combobox.Chips>

        <Combobox.Portal
          container={
            document.querySelector<HTMLElement>(`[data-slot="modal-dialog"]`) ??
            undefined
          }
        >
          <Combobox.Positioner
            side="bottom"
            align="start"
            sideOffset={4}
            className={menuStyles.positioner}
          >
            <Combobox.Popup
              render={<PopupSurface />}
              className={`${menuStyles.content} w-80 max-w-[calc(100vw-2rem)]`}
            >
              <Combobox.List aria-label={`${label}の候補`}>
                {(item: TaxonomyOption) => (
                  <Combobox.Item
                    key={`${item.kind}-${item.value}`}
                    value={item}
                    className={styles.item}
                  >
                    {item.kind === "new" ? (
                      <Plus
                        aria-hidden="true"
                        className={`size-3.5 ${styles.itemIcon}`}
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={styles.itemDot}
                        style={{ backgroundColor: taxonomyColor(item.value) }}
                      />
                    )}
                    <span className={styles.itemLabel}>{item.label}</span>
                    {item.count !== null ? (
                      <span className={styles.itemCount}>· {item.count}</span>
                    ) : null}
                    <Combobox.ItemIndicator className={styles.indicator}>
                      <span aria-hidden="true">✓</span>
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                )}
              </Combobox.List>
              <Combobox.Empty className={styles.empty}>
                一致する候補がありません
              </Combobox.Empty>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>

      {shownError ? (
        <span className="text-danger text-xs" role="alert">
          {shownError}
        </span>
      ) : null}
    </div>
  );
};
