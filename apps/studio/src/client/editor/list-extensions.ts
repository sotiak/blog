import {
  type Attribute,
  type JSONContent,
  type MarkdownParseHelpers,
  type MarkdownParseResult,
  type MarkdownRendererHelpers,
  type MarkdownToken,
} from "@tiptap/core";
import { BulletList, OrderedList } from "@tiptap/extension-list";

/**
 * GFM list extensions that preserve loose ("spread") lists.
 *
 * `compareMarkdownAst` treats a loose list (blank lines between items) as
 * semantically different from a tight one. The stock Tiptap serializer always
 * writes tight lists, so a round trip would change the AST even though no text
 * changed. These extensions keep the parsed `spread` flag on the list node and
 * emit blank lines between items when it is set.
 */

const SPREAD_ATTRIBUTE = "spread";

type ListAttributes = {
  spread?: boolean;
  start?: number;
  type?: string | null;
};

const withSpreadAttribute = (
  attributes: Record<string, Attribute> | undefined,
): Record<string, Attribute> => ({
  ...attributes,
  [SPREAD_ATTRIBUTE]: { default: false, rendered: false },
});

/**
 * Detects a loose list token.
 *
 * Marked's built-in list tokenizer sets `loose`, but the ordered-list tokenizer
 * in @tiptap/extension-list rebuilds the token without it. A blank line inside
 * the token's raw source is used as a fallback signal.
 */
const isLooseListToken = (token: MarkdownToken): boolean => {
  if (token.loose === true) return true;
  const raw = typeof token.raw === "string" ? token.raw : "";
  return /\n[ \t]*\n/.test(raw);
};

const isSpread = (node: JSONContent): boolean =>
  (node.attrs as ListAttributes | undefined)?.spread === true;

const renderListChildren = (
  node: JSONContent,
  helpers: MarkdownRendererHelpers,
): string => {
  const children = Array.isArray(node.content) ? node.content : [];
  const separator = isSpread(node) ? "\n\n" : "\n";

  return children
    .map(
      (child, index) =>
        helpers.renderChild?.(child, index) ?? helpers.renderChildren([child]),
    )
    .join(separator);
};

const parseListItems = (
  token: MarkdownToken,
  helpers: MarkdownParseHelpers,
): JSONContent[] => (token.items ? helpers.parseChildren(token.items) : []);

/** Bullet list that keeps the loose/tight distinction from the source. */
export const LooseBulletList = BulletList.extend({
  addAttributes() {
    return withSpreadAttribute(this.parent?.());
  },

  parseMarkdown: (token, helpers): MarkdownParseResult => {
    if (token.type !== "list" || token.ordered) return [];
    return helpers.createNode(
      "bulletList",
      { [SPREAD_ATTRIBUTE]: isLooseListToken(token) },
      parseListItems(token, helpers),
    );
  },

  renderMarkdown: (node, helpers) => {
    if (!node.content) return "";
    return renderListChildren(node, helpers);
  },
});

/** Ordered list that keeps the loose/tight distinction from the source. */
export const LooseOrderedList = OrderedList.extend({
  addAttributes() {
    return withSpreadAttribute(this.parent?.());
  },

  parseMarkdown: (token, helpers): MarkdownParseResult => {
    if (token.type !== "list" || !token.ordered) return [];

    const attrs: ListAttributes = {
      [SPREAD_ATTRIBUTE]: isLooseListToken(token),
    };
    const start = typeof token.start === "number" ? token.start : 1;
    if (start !== 1) attrs.start = start;
    if (typeof token.typeMarker === "string") attrs.type = token.typeMarker;

    return helpers.createNode(
      "orderedList",
      attrs,
      parseListItems(token, helpers),
    );
  },

  renderMarkdown: (node, helpers) => {
    if (!node.content) return "";
    return renderListChildren(node, helpers);
  },
});
