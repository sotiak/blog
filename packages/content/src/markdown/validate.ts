import type { Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/**
 * Markdown validation shared by the Web build and Studio.
 *
 * Two checks live here:
 *
 * 1. `analyzeMarkdown` finds syntax the rich-text editor cannot represent.
 *    Studio must not convert such a post in rich mode, otherwise the syntax
 *    would silently disappear from the canonical Markdown.
 * 2. `compareMarkdownAst` compares the original Markdown with the Markdown
 *    produced by a rich-text round trip. Formatting differences are tolerated;
 *    semantic differences are not.
 */

/** Markdown constructs that the rich-text editor cannot represent. */
export type UnsupportedMarkdownFeature =
  | "html"
  | "html-comment"
  | "footnote"
  | "math"
  | "mdx"
  | "reference-definition";

/** A problem found while scanning Markdown source. */
export type MarkdownIssue = {
  feature: UnsupportedMarkdownFeature;
  message: string;
  /** 1-based line number. */
  line: number;
  /** 1-based column number. */
  column: number;
  /** Short excerpt of the offending line. */
  snippet: string;
};

/** Result of analyzing a Markdown body. */
export type MarkdownAnalysis = {
  issues: MarkdownIssue[];
  features: UnsupportedMarkdownFeature[];
  /** True when the rich-text editor can round-trip the source without loss. */
  canUseRichEditor: boolean;
};

const markdownParser = unified().use(remarkParse).use(remarkGfm);

/** Parses Markdown into an mdast tree. */
export const parseMarkdownAst = (markdown: string): Root =>
  markdownParser.parse(markdown) as Root;

/** Replaces a matched span with spaces, preserving line and column positions. */
const blankOut = (match: string): string => match.replace(/[^\n]/g, " ");

const fencedCodePattern =
  /^([ \t]{0,3}(`{3,}|~{3,})[^\n]*\n)([\s\S]*?)(\n[ \t]{0,3}\2[^\n]*(?:\n|$)|$)/gm;

const inlineCodePattern = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g;

/**
 * Masks code so syntax inside code blocks is not reported as prose.
 *
 * Indented code blocks are intentionally not masked: flagging a false
 * positive is safer than letting unsupported syntax slip through silently.
 */
export const maskMarkdownCode = (markdown: string): string => {
  const withoutFences = markdown.replace(fencedCodePattern, (match) =>
    blankOut(match),
  );

  return withoutFences.replace(inlineCodePattern, (match) => blankOut(match));
};

const autolinkPattern = /<(?:[a-z][a-z0-9+.-]*:[^<>\s]+|[^<>\s]+@[^<>\s]+)>/gi;
const htmlCommentPattern = /<!--/;
const htmlTagPattern = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>]|$)/g;
const footnotePattern = /\[\^[^\]]+\]/;
const referenceDefinitionPattern = /^[ \t]{0,3}\[([^\]^][^\]]*)\]:[ \t]*\S/;
const mathBlockPattern = /\$\$/;
const mathInlinePattern = /\$([^\s$][^$\n]*[^\s$]|[^\s$])\$/;
const mdxPattern = /^(?:import|export)\s/;

const getSnippet = (line: string): string => {
  const trimmed = line.trim();
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}...` : trimmed;
};

const addIssue = (
  issues: MarkdownIssue[],
  feature: UnsupportedMarkdownFeature,
  message: string,
  lineIndex: number,
  column: number,
  line: string,
) => {
  issues.push({
    feature,
    message,
    line: lineIndex + 1,
    column,
    snippet: getSnippet(line),
  });
};

/**
 * Finds Markdown syntax that the rich-text editor cannot represent.
 *
 * Line numbers refer to the analyzed body, not the whole file.
 */
export const analyzeMarkdown = (markdown: string): MarkdownAnalysis => {
  const masked = maskMarkdownCode(markdown);
  const lines = masked.split("\n");
  const issues: MarkdownIssue[] = [];

  lines.forEach((line, lineIndex) => {
    if (htmlCommentPattern.test(line)) {
      addIssue(
        issues,
        "html-comment",
        "HTML comments cannot be represented in the rich-text editor.",
        lineIndex,
        line.indexOf("<!--") + 1,
        line,
      );
    }

    const withoutAutolinks = line.replace(autolinkPattern, (match) =>
      blankOut(match),
    );

    if (!htmlCommentPattern.test(line)) {
      htmlTagPattern.lastIndex = 0;
      const tag = htmlTagPattern.exec(withoutAutolinks);
      if (tag) {
        addIssue(
          issues,
          "html",
          `Raw HTML (<${tag[1]}>) cannot be represented in the rich-text editor.`,
          lineIndex,
          tag.index + 1,
          line,
        );
      }
    }

    if (footnotePattern.test(line)) {
      const index = line.search(footnotePattern);
      addIssue(
        issues,
        "footnote",
        "Footnotes are not supported by the rich-text editor.",
        lineIndex,
        index + 1,
        line,
      );
    }

    if (referenceDefinitionPattern.test(line)) {
      addIssue(
        issues,
        "reference-definition",
        "Reference-style link definitions are not preserved by the rich-text editor.",
        lineIndex,
        1,
        line,
      );
    }

    if (mathBlockPattern.test(line) || mathInlinePattern.test(line)) {
      addIssue(
        issues,
        "math",
        "LaTeX math is not rendered by the blog; edit it in Markdown source mode.",
        lineIndex,
        1,
        line,
      );
    }

    if (mdxPattern.test(line)) {
      addIssue(
        issues,
        "mdx",
        "MDX import/export syntax is not supported.",
        lineIndex,
        1,
        line,
      );
    }
  });

  const features = [...new Set(issues.map((issue) => issue.feature))];

  return {
    issues,
    features,
    canUseRichEditor: issues.length === 0,
  };
};

/**
 * Normalizes an mdast tree for semantic comparison.
 *
 * Formatting changes (list markers, heading style, escaping) are ignored
 * because the parser resolves them into identical nodes. Position data is
 * dropped, and optional fields are normalized to stable defaults.
 */
const normalizeAstNode = (node: unknown): unknown => {
  if (Array.isArray(node)) {
    return node.map(normalizeAstNode);
  }

  if (typeof node !== "object" || node === null) {
    return node;
  }

  const source = node as Record<string, unknown>;
  const normalized: Record<string, unknown> = {};
  const type = source["type"];

  for (const key of Object.keys(source).sort()) {
    if (key === "position" || key === "data") continue;

    const value = source[key];
    if (key === "children") {
      normalized[key] = normalizeAstNode(value);
      continue;
    }

    if (value === undefined) continue;
    normalized[key] = normalizeAstNode(value);
  }

  if (type === "code") {
    normalized["lang"] = source["lang"] ?? "";
    normalized["meta"] = source["meta"] ?? "";
  }

  if (type === "list") {
    normalized["ordered"] = source["ordered"] ?? false;
    normalized["start"] = source["start"] ?? null;
    normalized["spread"] = source["spread"] ?? false;
  }

  if (type === "listItem" || type === "tableCell") {
    normalized["spread"] = source["spread"] ?? false;
  }

  if (type === "table") {
    normalized["align"] = source["align"] ?? [];
  }

  if (type === "link" || type === "image" || type === "definition") {
    normalized["title"] = source["title"] ?? null;
  }

  if (type === "listItem" && "checked" in normalized) {
    normalized["checked"] = source["checked"] ?? null;
  }

  return normalized;
};

/** A semantic difference between two Markdown documents. */
export type MarkdownDifference = {
  path: string;
  original: unknown;
  converted: unknown;
};

/**
 * Compares two Markdown sources semantically.
 *
 * Returns differences instead of throwing so Studio can show a warning and
 * fall back to source editing.
 */
export const compareMarkdownAst = (
  original: string,
  converted: string,
): { equal: boolean; differences: MarkdownDifference[] } => {
  const left = normalizeAstNode(parseMarkdownAst(original));
  const right = normalizeAstNode(parseMarkdownAst(converted));
  const differences: MarkdownDifference[] = [];

  collectDifferences(left, right, "root", differences, 20);

  return { equal: differences.length === 0, differences };
};

const collectDifferences = (
  left: unknown,
  right: unknown,
  path: string,
  differences: MarkdownDifference[],
  limit: number,
): void => {
  if (differences.length >= limit) return;

  if (left === right) return;

  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null ||
    Array.isArray(left) !== Array.isArray(right)
  ) {
    differences.push({ path, original: left, converted: right });
    return;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
      if (differences.length >= limit) return;
      collectDifferences(
        left[index],
        right[index],
        `${path}[${index}]`,
        differences,
        limit,
      );
    }
    return;
  }

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = new Set([
    ...Object.keys(leftRecord),
    ...Object.keys(rightRecord),
  ]);

  for (const key of [...keys].sort()) {
    if (differences.length >= limit) return;
    collectDifferences(
      leftRecord[key],
      rightRecord[key],
      `${path}.${key}`,
      differences,
      limit,
    );
  }
};
