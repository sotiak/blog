import {
  analyzeMarkdown,
  compareMarkdownAst,
  type MarkdownAnalysis,
  type MarkdownDifference,
} from "@blog/content";

/**
 * Rich-editor safety guard (spec §6.4, ADR 0021).
 *
 * Two independent checks decide whether a Markdown body may be edited in rich
 * mode:
 *
 * 1. `analyzeMarkdown` rejects syntax the rich-text editor cannot represent.
 * 2. A parse → serialize round trip must produce a semantically identical AST.
 *
 * The round-trip check is injected so the decision logic stays pure and
 * testable without loading Tiptap extensions.
 */

export type MarkdownSafetyReason =
  "unsupported_syntax" | "round_trip_mismatch" | "serializer_unavailable";

export type MarkdownSafety = {
  /** True when the body may be loaded into the rich-text editor. */
  canUseRichEditor: boolean;
  analysis: MarkdownAnalysis;
  roundTripDifferences: MarkdownDifference[];
  /** Why rich editing is blocked. `null` when it is allowed. */
  reason: MarkdownSafetyReason | null;
};

export type MarkdownSafetyOptions = {
  /**
   * Converts Markdown through the rich editor and back.
   *
   * Returns `null` when the conversion itself fails. Omit to skip the
   * round-trip check (used when only syntax analysis is relevant).
   */
  roundTripMarkdown?: (markdown: string) => string | null;
};

const analysisFor = (markdown: string): MarkdownAnalysis => {
  try {
    return analyzeMarkdown(markdown);
  } catch {
    return {
      issues: [],
      features: [],
      canUseRichEditor: true,
    };
  }
};

/** Evaluates whether a Markdown body is safe for rich-text editing. */
export const evaluateMarkdownSafety = (
  markdown: string,
  options: MarkdownSafetyOptions = {},
): MarkdownSafety => {
  const analysis = analysisFor(markdown);

  if (markdown.trim().length === 0) {
    return {
      canUseRichEditor: true,
      analysis,
      roundTripDifferences: [],
      reason: null,
    };
  }

  if (!analysis.canUseRichEditor) {
    return {
      canUseRichEditor: false,
      analysis,
      roundTripDifferences: [],
      reason: "unsupported_syntax",
    };
  }

  const roundTrip = options.roundTripMarkdown;
  if (!roundTrip) {
    return {
      canUseRichEditor: true,
      analysis,
      roundTripDifferences: [],
      reason: null,
    };
  }

  let converted: string | null;
  try {
    converted = roundTrip(markdown);
  } catch {
    converted = null;
  }

  if (converted === null) {
    return {
      canUseRichEditor: false,
      analysis,
      roundTripDifferences: [],
      reason: "serializer_unavailable",
    };
  }

  const comparison = compareMarkdownAst(markdown, converted);
  if (!comparison.equal) {
    return {
      canUseRichEditor: false,
      analysis,
      roundTripDifferences: comparison.differences,
      reason: "round_trip_mismatch",
    };
  }

  return {
    canUseRichEditor: true,
    analysis,
    roundTripDifferences: [],
    reason: null,
  };
};

const featureLabels: Readonly<Record<string, string>> = {
  html: "生の HTML",
  "html-comment": "HTML コメント",
  footnote: "脚注",
  math: "数式 (LaTeX)",
  mdx: "MDX",
  "reference-definition": "参照リンク定義",
};

/** Formats the blocking reasons for display in the warning banner. */
export const describeMarkdownSafety = (safety: MarkdownSafety): string[] => {
  if (safety.canUseRichEditor) return [];

  if (safety.reason === "unsupported_syntax") {
    const lines = safety.analysis.issues.map((issue) => {
      const label = featureLabels[issue.feature] ?? issue.feature;
      return `${label}（${issue.line} 行目）`;
    });

    return [
      "この記事にはリッチテキストで表現できない Markdown が含まれるため、ソース編集モードを使用します。",
      ...lines,
    ];
  }

  if (safety.reason === "round_trip_mismatch") {
    return [
      "この記事はリッチテキストへの往復変換で内容が変わるため、リッチテキスト編集を無効にしました。原文は変更されていません。",
      `意味的な差分: ${safety.roundTripDifferences.length} 件`,
    ];
  }

  return [
    "リッチテキストへの変換処理を実行できなかったため、ソース編集モードを使用します。",
  ];
};

/** Short badge label for the current mode. */
export const describeMarkdownSafetyBadge = (safety: MarkdownSafety): string => {
  if (safety.canUseRichEditor) return "リッチテキスト編集可";
  if (safety.reason === "unsupported_syntax") return "未対応構文あり";
  if (safety.reason === "round_trip_mismatch") return "往復変換で差分あり";
  return "変換エラー";
};
