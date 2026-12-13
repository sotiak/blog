import {
  CALLOUT_MARKER_PATTERN,
  formatCalloutMarker,
  getCalloutTitle,
  isCalloutType,
  type CalloutType,
} from "@blog/content";
import {
  mergeAttributes,
  Node,
  type Attribute,
  type JSONContent,
  type MarkdownParseHelpers,
  type MarkdownParseResult,
  type MarkdownRendererHelpers,
  type MarkdownToken,
} from "@tiptap/core";

/**
 * GFM alert ("callout") node.
 *
 * Markdown stays the canonical format: a callout is a blockquote whose first
 * line carries a `[!NOTE]`-style marker. The custom marked tokenizer consumes
 * the whole blockquote, strips the `>` prefixes and parses the inner body as
 * regular block content, so lists, code blocks and tables inside a callout keep
 * working. The serializer re-emits the marker followed by the quoted body.
 */

export const CALLOUT_NODE_NAME = "callout";

/** Attributes stored on a callout node. */
export type CalloutAttributes = {
  type: CalloutType;
  /** Custom title as authored. `null` means "use the type default". */
  title: string | null;
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      /** Inserts a callout with an empty paragraph. */
      insertCallout: (type: CalloutType, customTitle?: string) => ReturnType;
      /** Updates the type and/or custom title of the selected callout. */
      updateCallout: (attributes: {
        type?: CalloutType;
        title?: string | null;
      }) => ReturnType;
    };
  }
}

const calloutTypePattern = "NOTE|TIP|IMPORTANT|WARNING|CAUTION";
const calloutStartPattern = new RegExp(
  `^ {0,3}>[ \\t]?\\[!(?:${calloutTypePattern})(?:\\/[^\\]\\n]*)?\\]`,
  "i",
);
const calloutStartAnywherePattern = new RegExp(
  `(^|\\n)( {0,3}>[ \\t]?\\[!(?:${calloutTypePattern})(?:\\/[^\\]\\n]*)?\\])`,
  "i",
);
const blockquoteLinePrefixPattern = /^ {0,3}>[ \t]?/;

const asCalloutType = (value: unknown): CalloutType | null =>
  typeof value === "string" && isCalloutType(value) ? value : null;

const asCustomTitle = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/** Returns the text emitted after the marker for a node. */
const getMarker = (attributes: unknown): string => {
  const type =
    asCalloutType((attributes as Partial<CalloutAttributes> | null)?.type) ??
    "note";
  const title = asCustomTitle(
    (attributes as Partial<CalloutAttributes> | null)?.title,
  );
  return formatCalloutMarker(type, title ?? undefined);
};

const prefixQuoteLine = (line: string): string =>
  line.trim() === "" ? ">" : `> ${line}`;

const renderBlock = (
  node: JSONContent,
  index: number,
  helpers: MarkdownRendererHelpers,
): string =>
  helpers.renderChild?.(node, index) ?? helpers.renderChildren([node]);

/** Builds the markdown token for a callout block starting at `src`. */
const tokenizeCallout = (
  src: string,
  helpers: {
    blockTokens: (markdown: string) => MarkdownToken[];
    isParagraphContinuation?: (line: string) => boolean;
  },
): MarkdownToken | null => {
  const lines = src.split("\n");
  const firstLine = lines[0] ?? "";
  const firstPrefix = blockquoteLinePrefixPattern.exec(firstLine);
  if (!firstPrefix) return null;

  const strippedFirstLine = firstLine.slice(firstPrefix[0].length);
  const markerMatch = CALLOUT_MARKER_PATTERN.exec(strippedFirstLine);
  if (!markerMatch) return null;

  const markerText = markerMatch[0];
  const bodyLines: string[] = [];
  const remainder = strippedFirstLine.slice(markerText.length);
  if (remainder.trim().length > 0) {
    bodyLines.push(remainder.trimStart());
  }

  let consumedLineCount = 1;
  let previousLineBlank = bodyLines.length === 0;

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const prefix = blockquoteLinePrefixPattern.exec(line);

    if (prefix) {
      const stripped = line.slice(prefix[0].length);
      bodyLines.push(stripped);
      previousLineBlank = stripped.trim() === "";
      consumedLineCount = index + 1;
      continue;
    }

    // A blank line ends the blockquote. Lazy continuation lines belong to the
    // callout paragraph, but only while the previous quoted line is not blank.
    if (line.trim() === "" || previousLineBlank) break;
    if (
      helpers.isParagraphContinuation &&
      !helpers.isParagraphContinuation(line)
    ) {
      break;
    }

    bodyLines.push(line);
    previousLineBlank = false;
    consumedLineCount = index + 1;
  }

  const body = bodyLines.join("\n").replace(/^\n+/, "").replace(/\n+$/, "");
  const tokens: MarkdownToken[] =
    body.length > 0 ? helpers.blockTokens(`${body}\n`) : [];

  return {
    type: CALLOUT_NODE_NAME,
    raw: lines.slice(0, consumedLineCount).join("\n"),
    calloutType: markerMatch[1]?.toLowerCase() ?? "note",
    customTitle: markerMatch[2],
    tokens,
  };
};

/** Parses a callout token into a `callout` node. */
const parseCalloutToken = (
  token: MarkdownToken,
  helpers: MarkdownParseHelpers,
): MarkdownParseResult => {
  const type = asCalloutType(token["calloutType"]) ?? "note";
  const title = asCustomTitle(token["customTitle"]);
  const content = helpers.parseChildren(token.tokens ?? []);

  return helpers.createNode(CALLOUT_NODE_NAME, { type, title }, content);
};

/** Renders a callout node back to `> [!TYPE]` Markdown. */
const renderCalloutMarkdown = (
  node: JSONContent,
  helpers: MarkdownRendererHelpers,
): string => {
  const marker = getMarker(node.attrs);
  const content = Array.isArray(node.content) ? node.content : [];

  if (content.length === 0) {
    return `> ${marker}`;
  }

  const output: string[] = [`> ${marker}`];
  content.forEach((child, index) => {
    const rendered = renderBlock(child, index, helpers);
    if (index > 0) output.push(">");
    for (const line of rendered.split("\n")) {
      output.push(prefixQuoteLine(line));
    }
  });

  return output.join("\n");
};

/**
 * Tiptap node for GitHub-style callouts.
 *
 * `content` is `block*` so a marker-only callout with no body can be
 * represented without inventing an empty paragraph.
 */
export const Callout = Node.create({
  name: CALLOUT_NODE_NAME,
  group: "block",
  content: "block*",
  defining: true,

  addAttributes() {
    const attributes: Record<string, Attribute> = {
      type: {
        default: "note" satisfies CalloutType,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute("data-callout-type"),
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-callout-type": asCalloutType(attributes["type"]) ?? "note",
        }),
      },
      title: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute("data-callout-title"),
        renderHTML: (attributes: Record<string, unknown>) => {
          const title = asCustomTitle(attributes["title"]);
          return title === null ? {} : { "data-callout-title": title };
        },
      },
    };

    return attributes;
  },

  parseHTML() {
    return [{ tag: `div[data-type="${CALLOUT_NODE_NAME}"]` }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const type = asCalloutType(node.attrs.type) ?? "note";
    const title = getCalloutTitle(
      type,
      asCustomTitle(node.attrs.title) ?? undefined,
    );

    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": CALLOUT_NODE_NAME,
        "data-callout-type": type,
        class: `callout callout-${type}`,
      }),
      ["div", { class: "callout-title", contenteditable: "false" }, title],
      ["div", { class: "callout-body" }, 0],
    ];
  },

  markdownTokenName: CALLOUT_NODE_NAME,

  markdownTokenizer: {
    name: CALLOUT_NODE_NAME,
    level: "block",
    start: (src: string) => {
      const match = calloutStartAnywherePattern.exec(src);
      return match ? match.index + (match[1]?.length ?? 0) : -1;
    },
    tokenize: (src: string, _tokens: MarkdownToken[], lexer) => {
      if (!calloutStartPattern.test(src)) {
        return undefined;
      }

      return (
        tokenizeCallout(src, {
          blockTokens: lexer.blockTokens,
          ...(lexer.isParagraphContinuation
            ? { isParagraphContinuation: lexer.isParagraphContinuation }
            : {}),
        }) ?? undefined
      );
    },
  },

  parseMarkdown: parseCalloutToken,
  renderMarkdown: renderCalloutMarkdown,

  addCommands() {
    return {
      insertCallout:
        (type: CalloutType, customTitle?: string) =>
        ({ chain }) =>
          chain()
            .insertContent({
              type: CALLOUT_NODE_NAME,
              attrs: { type, title: asCustomTitle(customTitle) },
              content: [{ type: "paragraph" }],
            })
            .run(),
      updateCallout:
        (attributes: { type?: CalloutType; title?: string | null }) =>
        ({ commands }) =>
          commands.updateAttributes(CALLOUT_NODE_NAME, {
            ...attributes,
            ...(attributes.title === undefined
              ? {}
              : { title: asCustomTitle(attributes.title) }),
          }),
    };
  },
});

export default Callout;
