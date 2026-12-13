/**
 * Renders a unified diff produced by `renderUnifiedDiff`.
 *
 * The component only splits text into lines and classes them; it never injects
 * HTML, so draft bodies cannot introduce markup here.
 */
export type DiffViewProps = {
  unified: string;
  additions?: number;
  deletions?: number;
  emptyMessage?: string;
};

const classifyLine = (line: string): string => {
  if (line.startsWith("+++") || line.startsWith("---")) {
    return "text-muted";
  }
  if (line.startsWith("@@")) return "text-accent";
  if (line.startsWith("+")) return "text-success";
  if (line.startsWith("-")) return "text-danger";
  return "";
};

export const DiffView = ({
  unified,
  additions,
  deletions,
  emptyMessage = "差分はありません。",
}: DiffViewProps) => {
  const trimmed = unified.trim();
  if (trimmed.length === 0 || trimmed === "--- a/index.md\n+++ b/index.md") {
    return <p className="text-muted text-sm">{emptyMessage}</p>;
  }

  const lines = unified.split("\n");

  return (
    <div className="flex flex-col gap-1">
      {additions !== undefined || deletions !== undefined ? (
        <p className="font-mono text-xs">
          <span className="text-success">+{additions ?? 0}</span>{" "}
          <span className="text-danger">-{deletions ?? 0}</span>
        </p>
      ) : null}
      <pre
        className="border-border bg-surface-secondary max-h-72 overflow-auto rounded-lg border p-3 font-mono text-xs leading-relaxed"
        aria-label="Markdown の差分"
        tabIndex={0}
      >
        {lines.map((line, index) => (
          <span key={`${index}-${line}`} className={classifyLine(line)}>
            {line}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
};
