import { Popover as BasePopover } from "@base-ui/react/popover";
import { Check, Plus, Search, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import type { TaxonomySuggestion } from "../../../shared/contracts";
import menuStyles from "../../components/ui/menu.module.css";
import { PopupSurface } from "../../components/ui/popup-surface";
import styles from "./TagsField.module.css";
import { taxonomyColor } from "./TaxonomyLabel";

/** Multi-select tags picker with a Linear-style "+" trigger and search popover. */
export type TagsFieldProps = {
  values: readonly string[];
  suggestions: readonly TaxonomySuggestion[];
  labelFor: (value: string) => string;
  onChange: (values: string[]) => void;
  error?: string | null;
};

type Option = {
  value: string;
  label: string;
  count: number | null;
};

export const TagsField = ({
  values,
  suggestions,
  labelFor,
  onChange,
  error = null,
}: TagsFieldProps) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const options = useMemo(() => {
    const map = new Map<string, Option>();
    for (const suggestion of suggestions) {
      map.set(suggestion.value, {
        value: suggestion.value,
        label: labelFor(suggestion.value),
        count: suggestion.count,
      });
    }
    for (const value of values) {
      if (!map.has(value)) {
        map.set(value, { value, label: labelFor(value), count: null });
      }
    }
    return [...map.values()];
  }, [labelFor, suggestions, values]);

  const normalized = query.trim().toLowerCase();
  const visible = options.filter(
    (option) =>
      normalized.length === 0 ||
      option.label.toLowerCase().includes(normalized) ||
      option.value.toLowerCase().includes(normalized),
  );
  const exact = options.some(
    (option) =>
      option.label.toLowerCase() === normalized ||
      option.value.toLowerCase() === normalized,
  );

  const toggle = (value: string) => {
    const next = values.includes(value)
      ? values.filter((item) => item !== value)
      : [...values, value];
    onChange(next);
  };

  return (
    <div>
      <BasePopover.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <BasePopover.Trigger
          className={values.length === 0 ? styles.addTrigger : styles.trigger}
          aria-label={values.length === 0 ? "タグを追加" : "Tagsを変更"}
          title={values.length === 0 ? "Add Tag" : "Tagsを変更"}
        >
          {values.length === 0 ? (
            <>
              <Tag aria-hidden="true" />
              <span>Add Tag</span>
            </>
          ) : (
            <Plus aria-hidden="true" className="size-3.5" />
          )}
        </BasePopover.Trigger>
        <BasePopover.Portal
          container={
            document.querySelector<HTMLElement>('[data-slot="modal-dialog"]') ??
            undefined
          }
        >
          <BasePopover.Positioner
            side="bottom"
            align="end"
            sideOffset={4}
            collisionAvoidance={{
              side: "none",
              align: "shift",
              fallbackAxisSide: "none",
            }}
            collisionPadding={8}
            className={menuStyles.positioner}
          >
            <BasePopover.Popup
              render={<PopupSurface />}
              className={styles.popover}
            >
              <div className={styles.searchRow}>
                <Search className={styles.searchIcon} aria-hidden="true" />
                <input
                  autoFocus
                  className={styles.searchInput}
                  aria-label="Tagsを検索"
                  placeholder="Tagsを検索…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <div
                className={styles.options}
                role="listbox"
                aria-multiselectable="true"
                aria-label="Tagsの候補"
              >
                {visible.map((option) => {
                  const checked = values.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={checked}
                      className={styles.option}
                      onClick={() => toggle(option.value)}
                    >
                      <span
                        className={styles.dot}
                        style={{ backgroundColor: taxonomyColor(option.value) }}
                        aria-hidden="true"
                      />
                      <span className={styles.label}>{option.label}</span>
                      {option.count !== null ? (
                        <span className={styles.count}>{option.count}</span>
                      ) : null}
                      {checked ? (
                        <Check className={styles.check} aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
                {query.trim().length > 0 && !exact ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    className={styles.option}
                    onClick={() => {
                      onChange([...values, query.trim()]);
                      setQuery("");
                    }}
                  >
                    <Plus className={styles.check} aria-hidden="true" />
                    <span className={styles.label}>
                      「{query.trim()}」を追加
                    </span>
                  </button>
                ) : null}
                {visible.length === 0 && query.trim().length === 0 ? (
                  <p className={styles.empty}>タグがありません。</p>
                ) : null}
              </div>
              {error ? (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              ) : null}
            </BasePopover.Popup>
          </BasePopover.Positioner>
        </BasePopover.Portal>
      </BasePopover.Root>
    </div>
  );
};
