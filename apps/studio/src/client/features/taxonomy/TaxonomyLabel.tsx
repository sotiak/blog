import styles from "./taxonomy.module.css";

/**
 * Linear-style label: a small colored dot followed by the label text.
 *
 * Linear uses labels without pill backgrounds; the color identifies the label
 * while the text stays quiet. Colors are deterministic per taxonomy value.
 */
const LABEL_COLORS = [
  "#e5484d",
  "#f76b15",
  "#f5b800",
  "#46a758",
  "#12a594",
  "#0090ff",
  "#6e56cf",
  "#8b8d98",
] as const;

/** Returns a stable Linear-like label color for a taxonomy value. */
export const taxonomyColor = (value: string): string => {
  let hash = 0;
  for (const char of value) {
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  }
  return LABEL_COLORS[Math.abs(hash) % LABEL_COLORS.length] ?? "#8b8d98";
};

export const TaxonomyLabel = ({
  value,
  label,
}: {
  value: string;
  label: string;
}) => (
  <span className={styles.label}>
    <span
      aria-hidden="true"
      className={styles.labelDot}
      style={{ backgroundColor: taxonomyColor(value) }}
    />
    <span className={styles.labelText}>{label}</span>
  </span>
);
