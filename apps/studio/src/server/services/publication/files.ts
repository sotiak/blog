import {
  buildPostSource,
  getPostDirPath,
  getPostIndexPath,
} from "@blog/content";
import type {
  Asset,
  Draft,
  SerializedFrontmatter,
} from "../../../shared/contracts";
import { badRequest, internalError } from "../../lib/errors";
import { encodeUtf8 } from "../../lib/text";
import type { GitHubClient } from "../github/types";
import type { SnapshotFileInput } from "./snapshots";

/**
 * Resolves the files that a publication snapshot must contain.
 *
 * The Markdown body is the source of truth. Relative image references are
 * resolved against the draft's private assets first, then against the
 * repository (unchanged published images). Any reference that cannot be
 * resolved aborts the intent so a broken image is never published silently.
 */

const imageReferencePattern = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export type ImageChange = {
  filename: string;
  contentType: string;
  size: number;
  change: "add" | "modify";
  assetId: string;
};

export type PlannedFileChange = {
  path: string;
  change: "add" | "modify";
};

export type PublicationFilePlan = {
  indexContent: string;
  baseIndexContent: string;
  baseIndexSha: string | null;
  indexChange: "add" | "modify";
  snapshotFiles: SnapshotFileInput[];
  fileChanges: PlannedFileChange[];
  images: ImageChange[];
  warnings: string[];
  referencedAssets: Asset[];
};

const normalizeReference = (raw: string): string | null => {
  if (/^(?:[a-z]+:)?\/\//i.test(raw) || /^data:/i.test(raw)) {
    return null;
  }

  let value = raw.trim().replace(/^<|>$/g, "");
  value = value.split("#")[0]?.split("?")[0] ?? "";
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }

  value = value.replace(/^\.\//, "");
  if (value.length === 0 || value.startsWith("/")) {
    return null;
  }

  if (value.split("/").some((segment) => segment === "..")) {
    return null;
  }

  return value;
};

const extractImageReferences = (markdown: string): string[] => {
  const references = new Set<string>();

  for (const match of markdown.matchAll(imageReferencePattern)) {
    const raw = match[1];
    if (!raw) continue;
    const normalized = normalizeReference(raw);
    if (normalized) {
      references.add(normalized);
    }
  }

  return [...references].sort();
};

const decodeBase64Text = (base64: string): string => {
  const binary = atob(base64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new TextDecoder().decode(bytes);
};

/** Plans the immutable files for a publication snapshot. */
export const planPublicationFiles = async (input: {
  github: GitHubClient;
  bucket: R2Bucket;
  draft: Draft;
  frontmatter: SerializedFrontmatter;
  assets: readonly Asset[];
  baseRef?: string;
}): Promise<PublicationFilePlan> => {
  const { draft, frontmatter } = input;
  const dirPath = getPostDirPath(draft.slug);
  const indexPath = getPostIndexPath(draft.slug);
  const baseRef = input.baseRef ?? "master";

  const indexContent = buildPostSource({
    frontmatter,
    body: draft.markdown,
  });
  const indexBytes = encodeUtf8(indexContent);

  const baseIndex = await input.github.getFile(indexPath, baseRef);
  const baseIndexContent = baseIndex
    ? decodeBase64Text(baseIndex.contentBase64)
    : null;

  const assetsByName = new Map(
    input.assets.map((asset) => [asset.filename, asset]),
  );
  const references = extractImageReferences(draft.markdown);
  const warnings: string[] = [];

  const baseEntries = baseIndex
    ? await input.github.listDirectory(dirPath, baseRef)
    : [];

  const baseFileExists = async (reference: string): Promise<boolean> => {
    if (!baseIndex) return false;

    if (!reference.includes("/")) {
      return baseEntries.some(
        (entry) => entry.name === reference && entry.type === "file",
      );
    }

    const file = await input.github.getFile(`${dirPath}/${reference}`, baseRef);
    return file !== null;
  };

  const snapshotFiles: SnapshotFileInput[] = [
    { path: indexPath, bytes: indexBytes, contentType: "text/markdown" },
  ];
  const images: ImageChange[] = [];
  const referencedAssets: Asset[] = [];
  const referencedAssetIds = new Set<string>();

  for (const reference of references) {
    const asset = assetsByName.get(reference);

    if (asset) {
      if (referencedAssetIds.has(asset.id)) continue;
      referencedAssetIds.add(asset.id);
      referencedAssets.push(asset);

      const object = await input.bucket.get(asset.objectKey);
      if (!object) {
        throw internalError(
          "Draft image data is missing from private storage.",
        );
      }

      const existsInBase = await baseFileExists(reference);
      snapshotFiles.push({
        path: `${dirPath}/${reference}`,
        bytes: new Uint8Array(await object.arrayBuffer()),
        contentType: asset.contentType,
      });
      images.push({
        filename: reference,
        contentType: asset.contentType,
        size: asset.size,
        change: existsInBase ? "modify" : "add",
        assetId: asset.id,
      });
      continue;
    }

    const existsInBase = await baseFileExists(reference);
    if (!existsInBase) {
      throw badRequest(
        `Image reference "${reference}" does not match an uploaded image or an existing published image.`,
      );
    }
  }

  for (const asset of input.assets) {
    if (!referencedAssetIds.has(asset.id)) {
      warnings.push(
        `アップロード済み画像 "${asset.filename}" は本文から参照されていないためコミットされません。`,
      );
    }
  }

  const fileChanges: PlannedFileChange[] = [
    {
      path: indexPath,
      change: baseIndex ? "modify" : "add",
    },
    ...images.map((image) => ({
      path: `${dirPath}/${image.filename}`,
      change: image.change,
    })),
  ];

  return {
    indexContent,
    baseIndexContent: baseIndexContent ?? "",
    baseIndexSha: baseIndex?.sha ?? null,
    indexChange: baseIndex ? "modify" : "add",
    snapshotFiles,
    fileChanges,
    images,
    warnings,
    referencedAssets,
  };
};
