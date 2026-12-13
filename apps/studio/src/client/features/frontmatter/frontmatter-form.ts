import { isValidTaxonomyId } from "@blog/content";
import {
  serializedFrontmatterSchema,
  type SerializedFrontmatter,
} from "../../../shared/contracts";
import { validateTaxonomyValue } from "../taxonomy/taxonomy-logic";

/**
 * Frontmatter form values and validation.
 *
 * The form is a flat view of `SerializedFrontmatter` (`created` as a
 * `datetime-local` string, `categories` as a chip array). Categories are
 * open-ended: any URL-safe value is accepted, including values that are not in
 * the curated label map.
 */

export type FrontmatterFormValues = {
  title: string;
  description: string;
  created: string;
  draft: boolean;
  id: string;
  categories: string[];
};

export type FrontmatterField = keyof FrontmatterFormValues;

export type FrontmatterErrors = Partial<Record<FrontmatterField, string>>;

export type FrontmatterValidation =
  | { ok: true; frontmatter: SerializedFrontmatter }
  | { ok: false; errors: FrontmatterErrors; summary: string };

/** Pads a number to two digits. */
const pad2 = (value: number): string => value.toString().padStart(2, "0");

/** Converts an ISO timestamp to a `datetime-local` input value (local time). */
export const toDateTimeLocalValue = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

/** Converts a `datetime-local` input value to an ISO timestamp. */
export const fromDateTimeLocalValue = (value: string): string | null => {
  if (value.trim().length === 0) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
};

/** Builds form values from stored frontmatter. */
export const formValuesFromFrontmatter = (
  frontmatter: SerializedFrontmatter,
): FrontmatterFormValues => ({
  title: frontmatter.title,
  description: frontmatter.description,
  created: toDateTimeLocalValue(frontmatter.created),
  draft: frontmatter.draft,
  id: frontmatter.id,
  categories: [...frontmatter.categories],
});

const fieldMessages: Readonly<Record<string, string>> = {
  title: "タイトルを入力してください。",
  description: "説明は 2000 文字以内で入力してください。",
  created: "作成日時を正しい形式で入力してください。",
  id: "ID は必須です。",
  categories: "カテゴリを 1 つ以上選択してください。",
};

const categoryFieldError = (values: readonly string[]): string | null => {
  if (values.length === 0) {
    return "カテゴリを 1 つ以上選択してください。";
  }

  const invalid = values.find((value) => !isValidTaxonomyId(value));
  if (invalid !== undefined) {
    return `カテゴリ「${invalid}」は使用できません。${validateTaxonomyValue(invalid) ?? ""}`;
  }

  if (new Set(values).size !== values.length) {
    return "カテゴリが重複しています。";
  }

  return null;
};

const mapSchemaIssue = (
  path: readonly PropertyKey[],
  fallback: string,
): { field: FrontmatterField; message: string } => {
  const field = path[0];
  if (
    field === "title" ||
    field === "description" ||
    field === "created" ||
    field === "draft" ||
    field === "id" ||
    field === "categories"
  ) {
    return {
      field,
      message: fieldMessages[field] ?? fallback,
    };
  }

  return { field: "title", message: fieldMessages.title ?? fallback };
};

/** Validates the form and produces serialized frontmatter. */
export const validateFrontmatterForm = (
  values: FrontmatterFormValues,
): FrontmatterValidation => {
  const errors: FrontmatterErrors = {};
  const created = fromDateTimeLocalValue(values.created);
  if (created === null) {
    errors.created = "作成日時を正しい形式で入力してください。";
  }

  const categoryError = categoryFieldError(values.categories);
  if (categoryError) errors.categories = categoryError;

  const candidate = {
    title: values.title,
    description: values.description,
    created: created ?? values.created,
    draft: values.draft,
    id: values.id,
    categories: [...values.categories],
  };

  const parsed = serializedFrontmatterSchema.safeParse(candidate);
  if (parsed.success && Object.keys(errors).length === 0) {
    return { ok: true, frontmatter: parsed.data };
  }

  if (parsed.success) {
    return {
      ok: false,
      errors,
      summary: "入力内容に誤りがあります。",
    };
  }

  for (const issue of parsed.error.issues) {
    const mapped = mapSchemaIssue(issue.path, issue.message);
    if (!errors[mapped.field]) errors[mapped.field] = mapped.message;
  }

  return {
    ok: false,
    errors,
    summary: "入力内容に誤りがあります。",
  };
};
