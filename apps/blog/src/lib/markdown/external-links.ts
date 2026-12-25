import { defineHastPlugin } from "satteri";

const isExternalHref = (href: string): boolean =>
  /^https?:\/\//i.test(href) || href.startsWith("//");

export const externalLinksPlugin = defineHastPlugin({
  name: "external-links",
  element: {
    filter: ["a"],
    visit(node, ctx) {
      const href = node.properties.href;

      if (typeof href !== "string" || !isExternalHref(href)) return;

      ctx.setProperty(node, "target", "_blank");
      ctx.setProperty(node, "rel", ["noopener", "noreferrer"]);
    },
  },
});
