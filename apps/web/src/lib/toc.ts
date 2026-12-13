import type { MarkdownHeading } from "astro";

export type TocHeading = MarkdownHeading & { subheadings: TocHeading[] };

/**
 * Builds the nested table of contents for a post.
 *
 * @see https://kld.dev/building-table-of-contents/
 */
export const buildToc = (headings: MarkdownHeading[]): TocHeading[] => {
  const toc: TocHeading[] = [];
  const byDepth = new Map<number, TocHeading>();

  for (const heading of headings) {
    const node: TocHeading = { ...heading, subheadings: [] };
    byDepth.set(node.depth, node);

    if (node.depth === 2) {
      toc.push(node);
    } else {
      byDepth.get(node.depth - 1)?.subheadings.push(node);
    }
  }

  return toc;
};
