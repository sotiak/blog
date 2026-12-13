import { compareMarkdownAst } from "@blog/content";
import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { createMarkdownManager } from "../../../src/client/editor/extensions";

/**
 * GFM callout round trip through the official Markdown manager.
 *
 * The custom tokenizer must produce a `callout` node, and the serializer must
 * re-emit the marker without changing the Markdown AST.
 */
const manager = createMarkdownManager();

const roundTrip = (markdown: string): string => {
  const json = manager.parse(markdown);
  return manager.serialize(json);
};

const firstNode = (markdown: string): JSONContent => {
  const json = manager.parse(markdown);
  return json.content?.[0] ?? {};
};

describe("callout markdown round trip", () => {
  it("parses a default-title callout into a callout node", () => {
    const node = firstNode("> [!NOTE]\n> 本文です。\n");
    expect(node.type).toBe("callout");
    expect(node.attrs?.["type"]).toBe("note");
    expect(node.attrs?.["title"]).toBeNull();
    expect(node.content?.some((child) => child.type === "paragraph")).toBe(
      true,
    );
  });

  it("keeps a custom title and callout type", () => {
    const node = firstNode("> [!WARNING/カスタム警告]\n> 注意。\n");
    expect(node.type).toBe("callout");
    expect(node.attrs?.["type"]).toBe("warning");
    expect(node.attrs?.["title"]).toBe("カスタム警告");

    const markdown = roundTrip("> [!WARNING/カスタム警告]\n> 注意。\n");
    expect(markdown).toContain("> [!WARNING/カスタム警告]");
    expect(
      compareMarkdownAst("> [!WARNING/カスタム警告]\n> 注意。\n", markdown)
        .equal,
    ).toBe(true);
  });

  it("omits default titles from the emitted marker", () => {
    const markdown = roundTrip("> [!TIP]\n> ヒント。\n");
    expect(markdown).toContain("> [!TIP]");
    expect(markdown).not.toContain("[!TIP/Tip]");
    expect(markdown).not.toContain("/Tip]");
  });

  const cases: Array<{ name: string; markdown: string }> = [
    { name: "single paragraph", markdown: "> [!NOTE]\n> 本文です。\n" },
    {
      name: "multiple paragraphs",
      markdown: "> [!TIP]\n> 最初の段落。\n>\n> 次の段落。\n",
    },
    {
      name: "bullet list",
      markdown: "> [!CAUTION]\n> - 項目1\n> - 項目2\n",
    },
    {
      name: "fenced code",
      markdown: "> [!NOTE]\n> ```ts\n> const x = 1;\n> ```\n",
    },
    {
      name: "table",
      markdown:
        "> [!IMPORTANT]\n> 表:\n>\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n",
    },
    {
      name: "between paragraphs",
      markdown: "前の段落。\n\n> [!NOTE]\n> 引用内の注意。\n\n後の段落。\n",
    },
    {
      name: "after a list",
      markdown: "- リスト前\n\n> [!NOTE]\n> 注意\n",
    },
  ];

  for (const testCase of cases) {
    it(`round-trips ${testCase.name}`, () => {
      const converted = roundTrip(testCase.markdown);
      const comparison = compareMarkdownAst(testCase.markdown, converted);
      expect(comparison.equal, JSON.stringify(comparison.differences)).toBe(
        true,
      );
    });
  }

  it("is stable when serialized twice", () => {
    const once = roundTrip("> [!NOTE]\n> 本文です。\n");
    const twice = roundTrip(once);
    expect(twice).toBe(once);
  });
});
