import { describe, expect, it } from "vitest";
import { roundTripMarkdown } from "../../../src/client/editor/extensions";
import {
  describeMarkdownSafety,
  evaluateMarkdownSafety,
} from "../../../src/client/editor/markdown-guard";

/**
 * Rich-editor safety guard decisions (spec §6.4, ADR 0021).
 *
 * The round-trip check is exercised with the real extension kit so the tests
 * fail if the editor conversion stops being lossless for supported syntax.
 */
const evaluate = (markdown: string) =>
  evaluateMarkdownSafety(markdown, { roundTripMarkdown });

describe("evaluateMarkdownSafety", () => {
  it("allows empty bodies", () => {
    const safety = evaluate("");
    expect(safety.canUseRichEditor).toBe(true);
    expect(safety.reason).toBeNull();
  });

  it("allows representative supported Markdown", () => {
    const supported = [
      "# 見出し\n\n本文です。\n",
      "- 項目1\n- 項目2\n\n1. 手順1\n2. 手順2\n",
      "> [!NOTE]\n> 注記です。\n",
      "> [!WARNING/Custom title]\n> カスタムタイトル。\n",
      "> [!TIP]\n> - リスト\n> - リスト2\n",
      "| a | b |\n| --- | --- |\n| 1 | 2 |\n",
      "```ts\nconst value = 1;\n```\n",
      "- [ ] 未完了\n- [x] 完了\n",
      "![alt](./image.png)\n",
      "~~打ち消し~~ と **太字** と [リンク](https://example.com)。\n",
    ];

    for (const markdown of supported) {
      const safety = evaluate(markdown);
      expect(safety.canUseRichEditor, markdown).toBe(true);
      expect(safety.reason, markdown).toBeNull();
    }
  });

  it("blocks raw HTML", () => {
    const safety = evaluate("<div>生の HTML</div>\n");
    expect(safety.canUseRichEditor).toBe(false);
    expect(safety.reason).toBe("unsupported_syntax");
    expect(safety.analysis.features).toContain("html");
  });

  it("blocks HTML comments", () => {
    const safety = evaluate("本文\n\n<!-- コメント -->\n");
    expect(safety.canUseRichEditor).toBe(false);
    expect(safety.analysis.features).toContain("html-comment");
  });

  it("blocks footnotes", () => {
    const safety = evaluate("本文[^1]\n\n[^1]: 脚注\n");
    expect(safety.canUseRichEditor).toBe(false);
    expect(safety.analysis.features).toContain("footnote");
  });

  it("blocks math and MDX", () => {
    expect(evaluate("$$\nx = 1\n$$\n").analysis.features).toContain("math");
    expect(evaluate("import x from 'y'\n").analysis.features).toContain("mdx");
  });

  it("blocks reference-style link definitions", () => {
    const safety = evaluate("[参照][ref]\n\n[ref]: https://example.com\n");
    expect(safety.canUseRichEditor).toBe(false);
    expect(safety.analysis.features).toContain("reference-definition");
  });

  it("reports the line of the offending syntax", () => {
    const safety = evaluate("1 行目\n\n2 行目\n\n<div>x</div>\n");
    expect(safety.canUseRichEditor).toBe(false);
    expect(safety.analysis.issues[0]?.line).toBe(5);

    const messages = describeMarkdownSafety(safety);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.join("\n")).toContain("5");
  });

  it("blocks when the round trip changes semantics", () => {
    const safety = evaluateMarkdownSafety("hello\n", {
      roundTripMarkdown: () => "goodbye\n",
    });

    expect(safety.canUseRichEditor).toBe(false);
    expect(safety.reason).toBe("round_trip_mismatch");
    expect(safety.roundTripDifferences.length).toBeGreaterThan(0);
  });

  it("blocks when the serializer is unavailable", () => {
    expect(
      evaluateMarkdownSafety("hello\n", { roundTripMarkdown: () => null })
        .reason,
    ).toBe("serializer_unavailable");

    expect(
      evaluateMarkdownSafety("hello\n", {
        roundTripMarkdown: () => {
          throw new Error("boom");
        },
      }).reason,
    ).toBe("serializer_unavailable");
  });

  it("skips the round-trip check when no serializer is provided", () => {
    const safety = evaluateMarkdownSafety("# heading\n");
    expect(safety.canUseRichEditor).toBe(true);
  });
});
