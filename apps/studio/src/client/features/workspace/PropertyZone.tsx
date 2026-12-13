import { getCategoryLabel, getTagLabel } from "@blog/content";
import { CircleDot, Clock, GitCommitHorizontal, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import type { SerializedFrontmatter } from "../../../shared/contracts";
import { Button } from "../../components/ui/button";
import type { LocalAsset, LocalDraft } from "../../storage/draft-model";
import { AssetStatusList } from "../assets/AssetStatusList";
import {
  formValuesFromFrontmatter,
  validateFrontmatterForm,
} from "../frontmatter/frontmatter-form";
import { FrontmatterForm } from "../frontmatter/FrontmatterForm";
import { ProductionPreviewCard } from "../preview/ProductionPreviewCard";
import { formatRecordVisibility } from "../publishing/publication-view";
import { CategoryField } from "../taxonomy/CategoryField";
import { TagsField } from "../taxonomy/TagsField";
import { taxonomyColor } from "../taxonomy/TaxonomyLabel";
import { useTaxonomy } from "../taxonomy/use-taxonomy";
import styles from "./PropertyZone.module.css";

export type PropertyZoneProps = {
  record: LocalDraft;
  frontmatter: SerializedFrontmatter;
  assets: readonly LocalAsset[];
  online: boolean;
  onChange: (frontmatter: SerializedFrontmatter) => void;
  onDelete: () => void;
};

const formatDate = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const Row = ({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) => (
  <div className={styles.row}>
    <span className={styles.rowIcon}>{icon}</span>
    <span className={styles.rowLabel}>{label}</span>
    <span className={styles.rowValue}>{children}</span>
  </div>
);

/** Quiet Linear-settings style property zone (desktop aside + compact dialog). */
export const PropertyZone = ({
  record,
  frontmatter,
  assets,
  online,
  onChange,
  onDelete,
}: PropertyZoneProps) => {
  const taxonomy = useTaxonomy();
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const values = formValuesFromFrontmatter(frontmatter);

  const updateCategory = (value: string) => {
    const validation = validateFrontmatterForm({
      ...values,
      categories: [value],
    });
    if (validation.ok) {
      setCategoryError(null);
      onChange(validation.frontmatter);
    } else
      setCategoryError(
        validation.errors.categories ?? "カテゴリを選択してください。",
      );
  };
  const updateTags = (next: string[]) => {
    const validation = validateFrontmatterForm({ ...values, tags: next });
    if (validation.ok) {
      setTagError(null);
      onChange(validation.frontmatter);
    } else setTagError(validation.errors.tags ?? "タグを確認してください。");
  };
  const category = frontmatter.categories[0];
  const tagsField = (
    <TagsField
      values={frontmatter.tags}
      suggestions={taxonomy.tags}
      labelFor={getTagLabel}
      onChange={updateTags}
      error={tagError}
    />
  );

  return (
    <div className={styles.zone}>
      <section className={styles.section} aria-label="プロパティ">
        <h2 className={styles.heading}>プロパティ</h2>
        <div className={styles.rows}>
          <Row
            icon={<CircleDot aria-hidden="true" className="size-4" />}
            label="ステータス"
          >
            {formatRecordVisibility(record)}
          </Row>
          <Row
            icon={<Clock aria-hidden="true" className="size-4" />}
            label="更新日時"
          >
            {formatDate(record.updatedAt)}
          </Row>
          <Row
            icon={<GitCommitHorizontal aria-hidden="true" className="size-4" />}
            label="リビジョン"
          >
            D1 {record.serverRevision} / L {record.localRevision}
          </Row>
        </div>
      </section>

      <section className={styles.section} aria-label="Category">
        <h2 className={styles.heading}>Category</h2>
        <div className={styles.labelRow}>
          <CategoryField
            variant="value"
            value={category}
            suggestions={taxonomy.categories}
            labelFor={getCategoryLabel}
            onChange={updateCategory}
          />
        </div>
        {categoryError ? (
          <span className="text-danger text-xs" role="alert">
            {categoryError}
          </span>
        ) : null}
      </section>

      <section className={styles.section} aria-label="Tags">
        <div className={styles.sectionHeader}>
          <h2 className={styles.heading}>Tags</h2>
          {frontmatter.tags.length > 0 ? tagsField : null}
        </div>
        <div className={styles.tagList}>
          {frontmatter.tags.length === 0 ? tagsField : null}
          {frontmatter.tags.map((tag) => (
            <span key={tag} className={styles.tag}>
              <span
                className={styles.dot}
                style={{ backgroundColor: taxonomyColor(tag) }}
                aria-hidden="true"
              />
              <span className={styles.labelText}>{getTagLabel(tag)}</span>
            </span>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-label="メタデータ">
        <h2 className={styles.heading}>メタデータ</h2>
        <FrontmatterForm
          frontmatter={frontmatter}
          showTaxonomy={false}
          onChange={onChange}
        />
      </section>

      <div className={styles.divider} />
      <AssetStatusList assets={assets} />
      <ProductionPreviewCard record={record} />

      <div className={styles.dangerZone}>
        <Button
          size="sm"
          variant="destructive"
          isDisabled={!online}
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
          記事を削除
        </Button>
      </div>
    </div>
  );
};
