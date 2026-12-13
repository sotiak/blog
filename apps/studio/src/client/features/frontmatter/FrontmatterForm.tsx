import { getCategoryLabel, getTagLabel } from "@blog/content";
import { useEffect, useRef, useState } from "react";
import type { SerializedFrontmatter } from "../../../shared/contracts";
import { Checkbox, Input, Label, TextArea } from "../../components/ui";
import { TaxonomyField } from "../taxonomy/TaxonomyField";
import { useTaxonomy } from "../taxonomy/use-taxonomy";
import {
  formValuesFromFrontmatter,
  validateFrontmatterForm,
  type FrontmatterErrors,
  type FrontmatterFormValues,
} from "./frontmatter-form";

/**
 * Frontmatter editing form.
 *
 * Only valid values are propagated to the draft. Editing here never touches the
 * Markdown body, and rich-text/body editing remains the writing surface.
 */
export type FrontmatterFormProps = {
  frontmatter: SerializedFrontmatter;
  disabled?: boolean;
  /** Hide categories/tags when they are edited in a dedicated labels section. */
  showTaxonomy?: boolean;
  onChange: (frontmatter: SerializedFrontmatter) => void;
};

const FieldHint = ({ message }: { message: string | null }) =>
  message ? (
    <span className="text-danger text-xs" role="alert">
      {message}
    </span>
  ) : null;

export const FrontmatterForm = ({
  frontmatter,
  disabled = false,
  showTaxonomy = true,
  onChange,
}: FrontmatterFormProps) => {
  const [values, setValues] = useState<FrontmatterFormValues>(() =>
    formValuesFromFrontmatter(frontmatter),
  );
  const [errors, setErrors] = useState<FrontmatterErrors>({});
  const lastEmittedRef = useRef<SerializedFrontmatter | null>(null);
  const taxonomy = useTaxonomy();

  useEffect(() => {
    if (lastEmittedRef.current === frontmatter) return;
    setValues(formValuesFromFrontmatter(frontmatter));
    setErrors({});
  }, [frontmatter]);

  const apply = (next: FrontmatterFormValues) => {
    setValues(next);
    const validation = validateFrontmatterForm(next);
    if (validation.ok) {
      setErrors({});
      lastEmittedRef.current = validation.frontmatter;
      onChange(validation.frontmatter);
      return;
    }

    setErrors(validation.errors);
  };

  const update = <Key extends keyof FrontmatterFormValues>(
    key: Key,
    value: FrontmatterFormValues[Key],
  ) => {
    apply({ ...values, [key]: value });
  };

  const fieldError = (field: keyof FrontmatterFormValues): string | null =>
    errors[field] ?? null;

  return (
    <form
      className="flex flex-col gap-3"
      aria-label="記事メタデータ"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="frontmatter-description">説明</Label>
        <TextArea
          id="frontmatter-description"
          aria-label="説明"
          value={values.description}
          disabled={disabled}
          maxLength={2000}
          rows={3}
          aria-invalid={fieldError("description") !== null}
          onChange={(event) => update("description", event.target.value)}
        />
        <FieldHint message={fieldError("description")} />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="frontmatter-created">作成日時</Label>
        <Input
          id="frontmatter-created"
          aria-label="作成日時"
          type="datetime-local"
          value={values.created}
          disabled={disabled}
          aria-invalid={fieldError("created") !== null}
          onChange={(event) => update("created", event.target.value)}
        />
        <FieldHint message={fieldError("created")} />
      </div>

      {showTaxonomy ? (
        <>
          <TaxonomyField
            label="カテゴリ"
            required
            values={values.categories}
            suggestions={taxonomy.categories}
            labelFor={getCategoryLabel}
            disabled={disabled}
            error={fieldError("categories")}
            onChange={(next) => update("categories", next)}
          />

          <TaxonomyField
            label="タグ"
            values={values.tags}
            suggestions={taxonomy.tags}
            labelFor={getTagLabel}
            disabled={disabled}
            error={fieldError("tags")}
            onChange={(next) => update("tags", next)}
          />
        </>
      ) : null}

      <Checkbox
        isSelected={values.draft}
        isDisabled={disabled}
        onChange={(selected) => update("draft", selected)}
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          下書きとして公開対象外にする（frontmatter draft）
        </Checkbox.Content>
      </Checkbox>

      <div className="flex flex-col gap-1">
        <Label htmlFor="frontmatter-id">記事 ID（読み取り専用）</Label>
        <Input
          id="frontmatter-id"
          aria-label="記事 ID（読み取り専用）"
          type="text"
          value={values.id}
          readOnly
          variant="secondary"
        />
      </div>
    </form>
  );
};
