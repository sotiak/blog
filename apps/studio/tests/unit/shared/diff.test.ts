import { describe, expect, it } from "vitest";

import { computeLineDiff, renderUnifiedDiff } from "../../../src/shared/diff";

describe("computeLineDiff", () => {
  it("reports no changes for identical text", () => {
    const diff = computeLineDiff("a\nb\nc", "a\nb\nc");

    expect(diff.additions).toBe(0);
    expect(diff.deletions).toBe(0);
    expect(diff.operations).toEqual([
      { type: "equal", originalLine: 1, newLine: 1, text: "a" },
      { type: "equal", originalLine: 2, newLine: 2, text: "b" },
      { type: "equal", originalLine: 3, newLine: 3, text: "c" },
    ]);
  });

  it("returns no operations for two empty texts", () => {
    expect(computeLineDiff("", "")).toEqual({
      operations: [],
      additions: 0,
      deletions: 0,
    });
  });

  it("ignores CRLF vs LF differences", () => {
    const diff = computeLineDiff("a\r\nb\r\n", "a\nb");

    expect(diff.additions).toBe(0);
    expect(diff.deletions).toBe(0);
    expect(diff.operations.map((operation) => operation.text)).toEqual([
      "a",
      "b",
    ]);
  });

  it("normalizes lone carriage returns", () => {
    expect(computeLineDiff("a\rb", "a\nb").additions).toBe(0);
  });

  it("does not treat a trailing newline as a line change", () => {
    expect(computeLineDiff("a\n", "a")).toEqual(computeLineDiff("a", "a"));
  });

  it("detects pure additions", () => {
    const diff = computeLineDiff("a\nb", "a\nb\nc");

    expect(diff.additions).toBe(1);
    expect(diff.deletions).toBe(0);
    expect(diff.operations.at(-1)).toEqual({
      type: "add",
      newLine: 3,
      text: "c",
    });
  });

  it("detects pure removals", () => {
    const diff = computeLineDiff("a\nb\nc", "a\nc");

    expect(diff.additions).toBe(0);
    expect(diff.deletions).toBe(1);
    expect(diff.operations).toContainEqual({
      type: "remove",
      originalLine: 2,
      text: "b",
    });
  });

  it("detects mixed edits", () => {
    const diff = computeLineDiff("a\nb\nc", "a\nB\nc");

    expect(diff.additions).toBe(1);
    expect(diff.deletions).toBe(1);
    expect(diff.operations).toEqual([
      { type: "equal", originalLine: 1, newLine: 1, text: "a" },
      { type: "remove", originalLine: 2, text: "b" },
      { type: "add", newLine: 2, text: "B" },
      { type: "equal", originalLine: 3, newLine: 3, text: "c" },
    ]);
  });

  it("assigns line numbers only to the relevant side", () => {
    const diff = computeLineDiff("a", "b");

    for (const operation of diff.operations) {
      if (operation.type === "add") {
        expect(operation.newLine).toBeDefined();
        expect(operation.originalLine).toBeUndefined();
      }
      if (operation.type === "remove") {
        expect(operation.originalLine).toBeDefined();
        expect(operation.newLine).toBeUndefined();
      }
    }
  });

  it("falls back to remove-then-add for very large inputs", () => {
    const original = Array.from(
      { length: 2000 },
      (_, index) => `old-${index}`,
    ).join("\n");
    const next = Array.from(
      { length: 2000 },
      (_, index) => `new-${index}`,
    ).join("\n");

    const diff = computeLineDiff(original, next);

    expect(diff.additions).toBe(2000);
    expect(diff.deletions).toBe(2000);
    expect(diff.operations).toHaveLength(4000);
    expect(
      diff.operations.slice(0, 2000).every((op) => op.type === "remove"),
    ).toBe(true);
    expect(diff.operations.slice(2000).every((op) => op.type === "add")).toBe(
      true,
    );
    expect(diff.operations.some((op) => op.type === "equal")).toBe(false);
  });
});

describe("renderUnifiedDiff", () => {
  it("renders headers only when nothing changed", () => {
    expect(renderUnifiedDiff("a\nb", "a\nb")).toBe(
      "--- a/index.md\n+++ b/index.md",
    );
  });

  it("uses the provided file label", () => {
    const rendered = renderUnifiedDiff("a", "a\nb", {
      fileLabel: "content/posts/hello/index.md",
    });

    expect(
      rendered.startsWith(
        "--- a/content/posts/hello/index.md\n+++ b/content/posts/hello/index.md\n",
      ),
    ).toBe(true);
  });

  it("renders an addition hunk with surrounding context", () => {
    const rendered = renderUnifiedDiff(
      "a\nb\nc\nd\ne\nf\ng",
      "a\nb\nc\nX\nd\ne\nf\ng",
    );

    expect(rendered).toBe(
      [
        "--- a/index.md",
        "+++ b/index.md",
        "@@ -1,6 +1,7 @@",
        " a",
        " b",
        " c",
        "+X",
        " d",
        " e",
        " f",
      ].join("\n"),
    );
  });

  it("renders a removal hunk with a configurable context", () => {
    const rendered = renderUnifiedDiff("a\nb\nc\nd\ne", "a\nb\nd\ne", {
      contextLines: 1,
    });

    expect(rendered).toBe(
      [
        "--- a/index.md",
        "+++ b/index.md",
        "@@ -2,3 +2,2 @@",
        " b",
        "-c",
        " d",
      ].join("\n"),
    );
  });

  it("renders separate hunks for distant changes", () => {
    const original = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const next = ["a", "B", "c", "d", "e", "f", "g", "h", "I", "j"];

    const rendered = renderUnifiedDiff(original.join("\n"), next.join("\n"), {
      contextLines: 1,
    });
    const lines = rendered.split("\n");

    expect(lines.filter((line) => line.startsWith("@@ "))).toHaveLength(2);
    expect(rendered).toContain("-b");
    expect(rendered).toContain("+B");
    expect(rendered).toContain("-i");
    expect(rendered).toContain("+I");
    expect(rendered).toContain("@@ -1,3 +1,3 @@");
    expect(rendered).toContain("@@ -8,3 +8,3 @@");
  });

  it("renders a whole-file addition", () => {
    const rendered = renderUnifiedDiff("", "a\nb");

    expect(rendered).toBe(
      ["--- a/index.md", "+++ b/index.md", "@@ -1,0 +1,2 @@", "+a", "+b"].join(
        "\n",
      ),
    );
  });

  it("renders a whole-file removal", () => {
    const rendered = renderUnifiedDiff("a\nb", "");

    expect(rendered).toContain("@@ -1,2 +1,0 @@");
    expect(rendered).toContain("-a");
    expect(rendered).toContain("-b");
  });

  it("summarizes the same change counts as computeLineDiff", () => {
    const original = "one\ntwo\nthree\nfour";
    const next = "one\ntwo-changed\nthree\nfour\nfive";
    const diff = computeLineDiff(original, next);
    const rendered = renderUnifiedDiff(original, next);

    const addedLines = rendered
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"));
    const removedLines = rendered
      .split("\n")
      .filter((line) => line.startsWith("-") && !line.startsWith("---"));

    expect(addedLines).toHaveLength(diff.additions);
    expect(removedLines).toHaveLength(diff.deletions);
  });
});
