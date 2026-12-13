import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { TaxonomySuggestion } from "../../../shared/contracts";
import menuStyles from "../../components/ui/menu.module.css";
import { PopupSurface } from "../../components/ui/popup-surface";
import categoryStyles from "./CategoryField.module.css";
import { buildTaxonomyOptions, type TaxonomyOption } from "./taxonomy-logic";
import styles from "./taxonomy.module.css";

/** Single-select, searchable category picker (open-ended values). */
export type CategoryFieldProps = {
  label?: string;
  value: string | undefined;
  suggestions: readonly TaxonomySuggestion[];
  labelFor: (value: string) => string;
  onChange: (value: string) => void;
  error?: string | null;
  variant?: "field" | "plus" | "value";
};

export const CategoryField = ({
  label = "Category",
  value,
  suggestions,
  labelFor,
  onChange,
  error = null,
  variant = "field",
}: CategoryFieldProps) => {
  const [query, setQuery] = useState("");
  const selected = useMemo<TaxonomyOption | null>(
    () =>
      value
        ? { kind: "suggestion", value, label: labelFor(value), count: null }
        : null,
    [labelFor, value],
  );
  const options = useMemo(
    () =>
      buildTaxonomyOptions(suggestions, query, []).filter(
        (option) => option.value !== value,
      ),
    [query, suggestions, value],
  );

  return (
    <Combobox.Root
      items={options}
      filteredItems={options}
      filter={null}
      value={selected}
      onValueChange={(item: TaxonomyOption | null) => {
        if (item) {
          onChange(item.value);
          setQuery("");
        }
      }}
      itemToStringLabel={(item: TaxonomyOption) => item.label}
      inputValue={query}
      onInputValueChange={setQuery}
    >
      {variant === "plus" ? (
        <Combobox.Trigger
          className={categoryStyles.plus}
          aria-label={`${label}を変更`}
          title={`${label}を変更`}
        >
          <Plus aria-hidden="true" className="size-3.5" />
        </Combobox.Trigger>
      ) : variant === "value" ? (
        <Combobox.Trigger
          className={categoryStyles.value}
          aria-label={`${label}を変更`}
          title={`${label}を変更`}
        >
          {selected ? (
            <span className={categoryStyles.current}>
              <span className={categoryStyles.dot} aria-hidden="true" />
              <span className={categoryStyles.currentLabel}>
                {selected.label}
              </span>
            </span>
          ) : (
            <span className={styles.placeholder}>{label}を選択</span>
          )}
          <ChevronDown aria-hidden="true" className="size-4" />
        </Combobox.Trigger>
      ) : (
        <Combobox.Trigger
          className={styles.trigger}
          aria-label={`${label}を検索`}
          data-invalid={error !== null || undefined}
        >
          {selected ? (
            <span className={categoryStyles.current}>
              <span className={categoryStyles.dot} aria-hidden="true" />
              <span className={categoryStyles.currentLabel}>
                {selected.label}
              </span>
            </span>
          ) : (
            <span className={styles.placeholder}>{label}を選択…</span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={`size-3.5 ${styles.chevron}`}
          />
        </Combobox.Trigger>
      )}
      <Combobox.Portal
        container={
          document.querySelector<HTMLElement>('[data-slot="modal-dialog"]') ??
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
            className={categoryStyles.popover}
          >
            <div className={categoryStyles.searchRow}>
              <Search
                aria-hidden="true"
                className={categoryStyles.searchIcon}
              />
              <Combobox.Input
                autoFocus
                className={categoryStyles.searchInput}
                aria-label={`${label}を検索`}
                placeholder={`${label}を検索…`}
              />
            </div>
            <div className={categoryStyles.options}>
              <Combobox.List aria-label={`${label}の候補`}>
                {(item: TaxonomyOption) => (
                  <Combobox.Item
                    key={`${item.kind}-${item.value}`}
                    value={item}
                    className={styles.item}
                  >
                    <span className={styles.itemLabel}>{item.label}</span>
                    {item.count !== null ? (
                      <span className={styles.itemCount}>{item.count}</span>
                    ) : null}
                    <Combobox.ItemIndicator className={styles.indicator}>
                      <Check aria-hidden="true" className="size-3.5" />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                )}
              </Combobox.List>
              <Combobox.Empty className={styles.empty}>
                一致する候補がありません
              </Combobox.Empty>
            </div>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
};
