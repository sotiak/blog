import type { Blockquote, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import remarkCallout from "../../src/markdown/remark-callout";

const parse = (markdown: string): Root => {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkCallout);
  return processor.runSync(processor.parse(markdown)) as Root;
};

const findBlockquotes = (tree: Root): Blockquote[] => {
  const found: Blockquote[] = [];
  const visit = (node: Root | Root["children"][number]) => {
    if (node.type === "blockquote") {
      found.push(node);
    }
    if ("children" in node) {
      node.children.forEach(visit);
    }
  };
  visit(tree);
  return found;
};

describe("remark-callout", () => {
  it("transforms a GFM alert blockquote into a callout", () => {
    const tree = parse("> [!NOTE]\n> Body\n");
    const [callout] = findBlockquotes(tree);

    expect(callout).toBeDefined();
    expect(callout?.data).toEqual({
      hName: "div",
      hProperties: {
        className: [
          "admonition",
          "note",
          "markdown-alert",
          "markdown-alert-note",
        ],
        dir: "auto",
      },
    });

    const title = callout?.children[0];
    expect(title?.type).toBe("paragraph");
    if (title?.type !== "paragraph") return;
    expect(title.children[0]).toMatchObject({ type: "text", value: "Note" });
    expect(
      (title.data as Record<string, unknown> | undefined)?.["hProperties"],
    ).toEqual({
      className: ["admonition-title", "markdown-alert-title"],
      dir: "auto",
    });

    const body = callout?.children[1];
    expect(body?.type).toBe("paragraph");
    if (body?.type !== "paragraph") return;
    expect(body.children[0]).toMatchObject({ type: "text", value: "Body" });
  });

  it("uses a custom title", () => {
    const tree = parse("> [!WARNING/Custom title]\n> Body\n");
    const [callout] = findBlockquotes(tree);
    const title = callout?.children[0];
    if (title?.type !== "paragraph") throw new Error("missing title");
    expect(title.children[0]).toMatchObject({
      type: "text",
      value: "Custom title",
    });
  });

  it("keeps inline content after the marker", () => {
    const tree = parse("> [!TIP] Read this\n> More\n");
    const [callout] = findBlockquotes(tree);
    const content = callout?.children[1];
    if (content?.type !== "paragraph") throw new Error("missing content");
    expect(content.children[0]).toMatchObject({ type: "text" });
    const value = (content.children[0] as { value: string }).value;
    expect(value).toContain("Read this");
    expect(value).toContain("More");
  });

  it("leaves ordinary blockquotes untouched", () => {
    const tree = parse("> Just a quote\n");
    const [quote] = findBlockquotes(tree);
    expect(quote?.data).toBeUndefined();
    expect(quote?.children[0]?.type).toBe("paragraph");
  });

  it("leaves callout-like text outside a blockquote untouched", () => {
    const tree = parse("[!NOTE] Not a blockquote\n");
    expect(findBlockquotes(tree)).toHaveLength(0);
    expect(tree.children[0]?.type).toBe("paragraph");
  });

  it("transforms nested blockquotes", () => {
    const tree = parse("> [!NOTE]\n> Outer\n>\n> > [!TIP]\n> > Inner\n");
    const callouts = findBlockquotes(tree);
    expect(callouts).toHaveLength(2);
    for (const callout of callouts) {
      expect(callout.data).toMatchObject({ hName: "div" });
    }
  });
});
