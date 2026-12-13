/**
 * Line-based diff helpers shared by the server (intent preview) and client
 * (conflict resolution UI and preview of the pending change).
 */

export type DiffOperation = {
  type: "equal" | "add" | "remove";
  /** 1-based line number in the original text. */
  originalLine?: number;
  /** 1-based line number in the new text. */
  newLine?: number;
  text: string;
};

export type DiffSummary = {
  operations: DiffOperation[];
  additions: number;
  deletions: number;
};

const splitLines = (text: string): string[] => {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (normalized.length === 0) return [];
  const lines = normalized.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

/** Maximum edit distance budget before falling back to a whole-file diff. */
const MAX_DIFF_CELLS = 4_000_000;

/**
 * Computes a line diff using a longest-common-subsequence table.
 *
 * Very large inputs fall back to a coarse remove-then-add diff so the request
 * cannot be used to exhaust Worker CPU.
 */
export const computeLineDiff = (
  originalText: string,
  newText: string,
): DiffSummary => {
  const original = splitLines(originalText);
  const next = splitLines(newText);

  const cellCount = (original.length + 1) * (next.length + 1);
  if (cellCount > MAX_DIFF_CELLS) {
    const operations: DiffOperation[] = [
      ...original.map((text, index) => ({
        type: "remove" as const,
        originalLine: index + 1,
        text,
      })),
      ...next.map((text, index) => ({
        type: "add" as const,
        newLine: index + 1,
        text,
      })),
    ];
    return {
      operations,
      additions: next.length,
      deletions: original.length,
    };
  }

  const width = next.length + 1;
  const table = new Uint32Array((original.length + 1) * width);

  for (let i = original.length - 1; i >= 0; i -= 1) {
    for (let j = next.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        original[i] === next[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(
              table[(i + 1) * width + j] ?? 0,
              table[i * width + j + 1] ?? 0,
            );
    }
  }

  const operations: DiffOperation[] = [];
  let additions = 0;
  let deletions = 0;
  let i = 0;
  let j = 0;

  while (i < original.length && j < next.length) {
    if (original[i] === next[j]) {
      operations.push({
        type: "equal",
        originalLine: i + 1,
        newLine: j + 1,
        text: original[i] ?? "",
      });
      i += 1;
      j += 1;
    } else if (
      (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)
    ) {
      operations.push({
        type: "remove",
        originalLine: i + 1,
        text: original[i] ?? "",
      });
      deletions += 1;
      i += 1;
    } else {
      operations.push({
        type: "add",
        newLine: j + 1,
        text: next[j] ?? "",
      });
      additions += 1;
      j += 1;
    }
  }

  while (i < original.length) {
    operations.push({
      type: "remove",
      originalLine: i + 1,
      text: original[i] ?? "",
    });
    deletions += 1;
    i += 1;
  }

  while (j < next.length) {
    operations.push({
      type: "add",
      newLine: j + 1,
      text: next[j] ?? "",
    });
    additions += 1;
    j += 1;
  }

  return { operations, additions, deletions };
};

/** Renders a unified diff with three lines of context. */
export const renderUnifiedDiff = (
  originalText: string,
  newText: string,
  options: { contextLines?: number; fileLabel?: string } = {},
): string => {
  const contextLines = options.contextLines ?? 3;
  const diff = computeLineDiff(originalText, newText);
  const label = options.fileLabel ?? "index.md";

  const lines = [`--- a/${label}`, `+++ b/${label}`];
  let index = 0;

  while (index < diff.operations.length) {
    const operation = diff.operations[index];
    if (!operation) break;

    if (operation.type === "equal") {
      index += 1;
      continue;
    }

    // Collect a change run.
    const run: DiffOperation[] = [];
    while (index < diff.operations.length) {
      const current = diff.operations[index];
      if (!current || current.type === "equal") break;
      run.push(current);
      index += 1;
    }

    // Compute hunk bounds with context.
    const firstOriginal =
      run.find((item) => item.originalLine !== undefined)?.originalLine ?? 0;
    const firstNew =
      run.find((item) => item.newLine !== undefined)?.newLine ?? 0;

    const contextBefore: DiffOperation[] = [];
    for (
      let cursor = index - run.length - 1;
      cursor >= 0 && contextBefore.length < contextLines;
      cursor -= 1
    ) {
      const item = diff.operations[cursor];
      if (!item || item.type !== "equal") break;
      contextBefore.unshift(item);
    }

    const contextAfter: DiffOperation[] = [];
    for (
      let cursor = index;
      cursor < diff.operations.length && contextAfter.length < contextLines;
      cursor += 1
    ) {
      const item = diff.operations[cursor];
      if (!item || item.type !== "equal") break;
      contextAfter.push(item);
    }

    const oldStart = Math.max(
      1,
      (contextBefore[0]?.originalLine ?? firstOriginal) || 1,
    );
    const newStart = Math.max(1, (contextBefore[0]?.newLine ?? firstNew) || 1);
    const oldCount =
      contextBefore.length +
      run.filter((item) => item.type === "remove").length +
      contextAfter.length;
    const newCount =
      contextBefore.length +
      run.filter((item) => item.type === "add").length +
      contextAfter.length;

    lines.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const item of contextBefore) lines.push(` ${item.text}`);
    for (const item of run) {
      lines.push(`${item.type === "add" ? "+" : "-"}${item.text}`);
    }
    for (const item of contextAfter) lines.push(` ${item.text}`);
  }

  return lines.join("\n");
};
