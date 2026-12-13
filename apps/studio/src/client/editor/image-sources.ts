import type { JSONContent } from "@tiptap/core";

/**
 * Relative image source resolution for the editor and preview.
 *
 * Markdown stores images as `./<filename>`. While editing, the image bytes live
 * in IndexedDB as blobs, so the editor displays `blob:` URLs and converts them
 * back to relative paths before serializing. This keeps Markdown canonical.
 */

/** Normalizes a Markdown image source to the `<filename>` used as the asset key. */
export const toAssetFilename = (src: string): string | null => {
  if (!src.startsWith("./") || src.length <= 2) return null;
  const filename = src.slice(2);
  return filename.includes("..") ? null : filename;
};

/** Rewrites image sources in a Tiptap JSON document. */
export const rewriteImageSources = (
  node: JSONContent,
  resolve: (src: string) => string,
): JSONContent => {
  const next: JSONContent = { ...node };

  const src = node.attrs?.["src"];
  if (node.type === "image" && typeof src === "string") {
    next.attrs = { ...node.attrs, src: resolve(src) };
  }

  if (Array.isArray(node.content)) {
    next.content = node.content.map((child) =>
      rewriteImageSources(child, resolve),
    );
  }

  return next;
};

/** Replaces `blob:` URLs in serialized Markdown with relative asset paths. */
export const restoreMarkdownImageUrls = (
  markdown: string,
  blobUrlToFilename: ReadonlyMap<string, string>,
): string => {
  let output = markdown;
  for (const [url, filename] of blobUrlToFilename) {
    output = output.split(url).join(`./${filename}`);
  }
  return output;
};

/** Creates the display-time resolver for locally stored assets. */
export const createImageResolver = (
  imageUrls: ReadonlyMap<string, string>,
): ((src: string) => string) => {
  return (src) => {
    const filename = toAssetFilename(src);
    if (filename === null) return src;
    return imageUrls.get(filename) ?? src;
  };
};
