import { describe, expect, it } from "vitest";
import {
  analyzeMarkdown,
  compareMarkdownAst,
  maskMarkdownCode,
} from "../../src/markdown/validate";

describe("analyzeMarkdown", () => {
  it("accepts prose the rich-text editor can represent", () => {
    const markdown = `# Heading

Paragraph with **bold**, *italic*, [a link](https://example.com) and \`inline code\`.

- item
- item

| a | b |
| - | - |
| 1 | 2 |

\`\`\`ts
const value = "<div>inside a fence</div>";
\`\`\`

> [!NOTE]
> Callout body.
`;

    const analysis = analyzeMarkdown(markdown);
    expect(analysis.issues).toEqual([]);
    expect(analysis.canUseRichEditor).toBe(true);
  });

  it("ignores HTML-looking syntax inside fenced and inline code", () => {
    const analysis = analyzeMarkdown(
      ["```html", "<div>fenced</div>", "```", "", "Use `<span>` inline."].join(
        "\n",
      ),
    );

    expect(analysis.issues).toEqual([]);
  });

  it("detects raw HTML blocks", () => {
    const analysis = analyzeMarkdown(
      ["<details>", "<summary>Gallery</summary>", "</details>"].join("\n"),
    );

    expect(analysis.features).toEqual(["html"]);
    expect(analysis.issues[0]).toMatchObject({
      feature: "html",
      line: 1,
    });
    expect(analysis.canUseRichEditor).toBe(false);
  });

  it("detects inline raw HTML", () => {
    const analysis = analyzeMarkdown("Text with <br> a break.");
    expect(analysis.features).toContain("html");
  });

  it("allows GFM autolinks and email autolinks", () => {
    expect(analyzeMarkdown("<https://example.com/path>").issues).toEqual([]);
    expect(analyzeMarkdown("<user@example.com>").issues).toEqual([]);
  });

  it("detects HTML comments", () => {
    expect(analyzeMarkdown("<!-- comment -->").features).toEqual([
      "html-comment",
    ]);
  });

  it("detects footnotes", () => {
    const analysis = analyzeMarkdown(
      "Text with a footnote[^1].\n\n[^1]: Note.",
    );
    expect(analysis.features).toContain("footnote");
  });

  it("detects reference-style link definitions", () => {
    const analysis = analyzeMarkdown(
      "[text][ref]\n\n[ref]: https://example.com",
    );
    expect(analysis.features).toContain("reference-definition");
  });

  it("detects math without flagging currency", () => {
    expect(analyzeMarkdown("Inline $x + y$ math.").features).toContain("math");
    expect(analyzeMarkdown("$$\nE = mc^2\n$$").features).toContain("math");
    expect(analyzeMarkdown("It costs $10 in total.").issues).toEqual([]);
    expect(analyzeMarkdown("From $5 to $10 in total.").issues).toEqual([]);
  });

  it("detects MDX imports", () => {
    expect(analyzeMarkdown("import { X } from './x'").features).toContain(
      "mdx",
    );
  });

  it("reports line numbers relative to the body", () => {
    const analysis = analyzeMarkdown(
      ["# Heading", "", "<div>html</div>"].join("\n"),
    );
    expect(analysis.issues[0]?.line).toBe(3);
  });
});

describe("maskMarkdownCode", () => {
  it("preserves line and column count", () => {
    const markdown = "```ts\nconst a = 1;\n```\ntext";
    const masked = maskMarkdownCode(markdown);
    expect(masked.split("\n")).toHaveLength(markdown.split("\n").length);
    expect(masked.length).toBe(markdown.length);
    expect(masked).not.toContain("const");
  });
});

describe("compareMarkdownAst", () => {
  it("treats formatting-only differences as equal", () => {
    expect(compareMarkdownAst("*italic*", "_italic_").equal).toBe(true);
    expect(compareMarkdownAst("# Heading", "Heading\n=======").equal).toBe(
      true,
    );
    expect(compareMarkdownAst("- a\n- b", "* a\n* b").equal).toBe(true);
    expect(
      compareMarkdownAst("[x](https://e.com)", "[x](<https://e.com>)").equal,
    ).toBe(true);
    expect(compareMarkdownAst("text", "text\n").equal).toBe(true);
  });

  it("detects semantic differences", () => {
    const changedText = compareMarkdownAst("hello", "hello world");
    expect(changedText.equal).toBe(false);
    expect(changedText.differences.length).toBeGreaterThan(0);

    expect(compareMarkdownAst("# Heading", "## Heading").equal).toBe(false);
    expect(compareMarkdownAst("**bold**", "*italic*").equal).toBe(false);
    expect(
      compareMarkdownAst("[a](https://a.com)", "[a](https://b.com)").equal,
    ).toBe(false);
  });

  it("detects lost callout markers as content differences", () => {
    const withCallout = "> [!NOTE]\n> Body";
    const withoutMarker = "> Body";
    expect(compareMarkdownAst(withCallout, withoutMarker).equal).toBe(false);
  });

  it("reports difference paths for diagnostics", () => {
    const result = compareMarkdownAst("hello", "changed");
    expect(result.differences[0]?.path).toContain("root");
  });
});
