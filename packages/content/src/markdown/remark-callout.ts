import type { Blockquote, Paragraph, Root, RootContent, Text } from "mdast";
import type { Plugin } from "unified";
import {
  consumeCalloutMarker,
  getCalloutTitle,
  type CalloutType,
} from "./callout";

/**
 * Render GFM callout blockquotes as styled HTML.
 *
 * This keeps the GitHub-flavored authoring syntax while letting the site own
 * the generated markup and CSS classes. The plugin is intentionally shared by
 * the Web build and Studio validation so both agree on callout semantics.
 */

const isText = (node: RootContent | undefined): node is Text =>
  node?.type === "text";

const trimOpeningBreak = (
  children: Paragraph["children"],
): Paragraph["children"] => {
  if (children[0]?.type === "break") {
    return children.slice(1);
  }

  return children;
};

const toCalloutType = (value: string): CalloutType => {
  // The parser already narrowed the value; this keeps the cast local.
  return value as CalloutType;
};

const prependCalloutTitle = (
  node: Blockquote,
  type: CalloutType,
  title: string,
) => {
  const children = node.children;
  const firstChild = children[0];
  const contentChildren =
    firstChild?.type === "paragraph" && firstChild.children?.length === 0
      ? children.slice(1)
      : children;

  node.children = [
    {
      children: [{ type: "text", value: title }],
      data: {
        hProperties: {
          className: ["admonition-title", "markdown-alert-title"],
          dir: "auto",
        },
      },
      type: "paragraph",
    },
    ...contentChildren,
  ];

  node.data = {
    hName: "div",
    hProperties: {
      className: [
        "admonition",
        type,
        "markdown-alert",
        `markdown-alert-${type}`,
      ],
      dir: "auto",
    },
  };
};

const transformCallouts = (node: Root | RootContent) => {
  if (node.type === "blockquote") {
    const firstChild = node.children?.[0];
    if (firstChild?.type === "paragraph") {
      const textChild = firstChild.children?.[0];
      if (isText(textChild) && textChild.value) {
        const parsed = consumeCalloutMarker(textChild.value);
        if (parsed) {
          if (parsed.rest.length > 0) {
            textChild.value = parsed.rest;
          } else {
            firstChild.children = trimOpeningBreak(
              firstChild.children.slice(1),
            );
          }

          const type = toCalloutType(parsed.marker.type);
          prependCalloutTitle(
            node,
            type,
            getCalloutTitle(type, parsed.marker.customTitle),
          );
        }
      }
    }
  }

  if ("children" in node) {
    node.children.forEach(transformCallouts);
  }
};

const remarkGithubAlerts: Plugin<[], Root> = () => {
  return (tree) => {
    transformCallouts(tree);
  };
};

export default remarkGithubAlerts;
