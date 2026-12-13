import {
  getExtension,
  getImageContentType,
  isSupportedImageFileName,
} from "@blog/content/paths";
import {
  MAX_IMAGE_BYTES,
  type Asset,
  type ImageContentType,
} from "../../shared/contracts";
import { badRequest, conflict, notFound, payloadTooLarge } from "../lib/errors";
import { sha256Hex } from "../lib/hash";

/**
 * Image upload validation and R2 storage (spec §10.4, §17).
 *
 * Validates MIME type, file signature, size, file name and path before any
 * bytes are stored. Unpublished images live in the private R2 bucket.
 */

export type ValidatedImage = {
  filename: string;
  contentType: ImageContentType;
  size: number;
  extension: string;
};

const signature = (bytes: Uint8Array, expected: readonly number[]): boolean =>
  expected.every((byte, index) => bytes[index] === byte);

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/** Detects the image type from magic bytes. */
export const detectImageType = (bytes: Uint8Array): ImageContentType | null => {
  if (signature(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }

  if (signature(bytes, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }

  const gifHeader = ascii(bytes, 0, 6);
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return "image/gif";
  }

  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "image/webp";
  }

  if (ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (brand === "avif" || brand === "avis") {
      return "image/avif";
    }
  }

  return null;
};

const stripControlCharacters = (value: string): string => {
  let result = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) {
      result += character;
    }
  }
  return result;
};

const sanitizeFilename = (name: string): string => {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = stripControlCharacters(base).replace(/^\.+/, "").trim();

  if (cleaned.length === 0 || cleaned.length > 255) {
    throw badRequest("Invalid image file name.");
  }

  return cleaned;
};

/** Extracts the filename from a multipart upload. */
export const validateImageUpload = async (
  file: File,
): Promise<ValidatedImage> => {
  if (file.size <= 0) {
    throw badRequest("Image file is empty.");
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw payloadTooLarge(
      `Image is too large. The maximum size is ${Math.floor(MAX_IMAGE_BYTES / (1024 * 1024))} MiB.`,
    );
  }

  const filename = sanitizeFilename(file.name || "image");
  if (!isSupportedImageFileName(filename)) {
    throw badRequest(
      "Unsupported image type. Use PNG, JPEG, WebP, GIF or AVIF.",
    );
  }

  const extension = getExtension(filename);
  const expectedContentType = getImageContentType(filename);
  if (!extension || !expectedContentType) {
    throw badRequest("Unsupported image type.");
  }

  const declaredType = file.type.trim().toLowerCase();
  if (declaredType.length > 0 && declaredType !== expectedContentType) {
    throw badRequest(
      `Image content type "${declaredType}" does not match the file extension.`,
    );
  }

  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const detected = detectImageType(head);
  if (!detected || detected !== expectedContentType) {
    throw badRequest("Image file signature does not match its file name.");
  }

  return {
    filename,
    contentType: expectedContentType as ImageContentType,
    size: file.size,
    extension,
  };
};

/** Builds the immutable R2 object key for an uploaded draft asset. */
export const buildAssetObjectKey = (
  draftId: string,
  assetId: string,
  extension: string,
): string => `drafts/${draftId}/${assetId}${extension}`;

/** Stores an uploaded image in private R2 and records its metadata in D1. */
export const storeDraftAsset = async (input: {
  bucket: R2Bucket;
  db: D1Database;
  draftId: string;
  assetId: string;
  file: File;
  now: string;
}): Promise<Asset> => {
  const validated = await validateImageUpload(input.file);

  const duplicate = await input.db
    .prepare(
      "SELECT id FROM assets WHERE draft_id = ?1 AND filename = ?2 LIMIT 1",
    )
    .bind(input.draftId, validated.filename)
    .first<{ id: string }>();

  if (duplicate) {
    throw conflict(
      `An image named "${validated.filename}" already exists in this draft.`,
    );
  }

  const objectKey = buildAssetObjectKey(
    input.draftId,
    input.assetId,
    validated.extension,
  );
  const bytes = await input.file.arrayBuffer();
  const digest = await sha256Hex(bytes);

  await input.bucket.put(objectKey, bytes, {
    httpMetadata: { contentType: validated.contentType },
    customMetadata: {
      sha256: digest,
      draftId: input.draftId,
      filename: validated.filename,
    },
  });

  const asset: Asset = {
    id: input.assetId,
    draftId: input.draftId,
    objectKey,
    filename: validated.filename,
    contentType: validated.contentType,
    size: validated.size,
    createdAt: input.now,
  };

  try {
    await input.db
      .prepare(
        `INSERT INTO assets
           (id, draft_id, object_key, filename, content_type, size, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        asset.id,
        asset.draftId,
        asset.objectKey,
        asset.filename,
        asset.contentType,
        asset.size,
        asset.createdAt,
      )
      .run();
  } catch (error) {
    // Do not leave an unreferenced object behind when the metadata insert
    // fails.
    await input.bucket.delete(objectKey).catch(() => undefined);
    throw error;
  }

  return asset;
};

/** Deletes a draft asset from R2 and D1. */
export const deleteDraftAsset = async (input: {
  bucket: R2Bucket;
  db: D1Database;
  draftId: string;
  assetId: string;
}): Promise<void> => {
  const row = await input.db
    .prepare("SELECT object_key FROM assets WHERE id = ?1 AND draft_id = ?2")
    .bind(input.assetId, input.draftId)
    .first<{ object_key: string }>();

  if (!row) {
    throw notFound("Asset not found.");
  }

  await input.db
    .prepare("DELETE FROM assets WHERE id = ?1 AND draft_id = ?2")
    .bind(input.assetId, input.draftId)
    .run();

  await input.bucket.delete(row.object_key);
};

export type OrphanCleanupResult = {
  scanned: number;
  deleted: number;
  kept: number;
  dryRun: boolean;
};

/**
 * Deletes unreferenced `drafts/` objects from R2 (spec §11.2).
 *
 * Objects referenced by a publication snapshot live under a separate,
 * immutable prefix and are never touched here. A grace period avoids racing an
 * upload whose D1 insert has not committed yet.
 */
export const cleanupOrphanedAssets = async (input: {
  bucket: R2Bucket;
  db: D1Database;
  now?: Date;
  minAgeMs?: number;
  dryRun?: boolean;
}): Promise<OrphanCleanupResult> => {
  const now = input.now ?? new Date();
  const minAgeMs = input.minAgeMs ?? 24 * 60 * 60 * 1000;
  const dryRun = input.dryRun ?? false;

  const { results } = await input.db
    .prepare("SELECT object_key FROM assets")
    .all<{ object_key: string }>();
  const referenced = new Set(results.map((row) => row.object_key));

  let scanned = 0;
  let deleted = 0;
  let kept = 0;
  let cursor: string | undefined;

  do {
    const listed = await input.bucket.list({ prefix: "drafts/", cursor });
    for (const object of listed.objects) {
      scanned += 1;
      if (referenced.has(object.key)) {
        kept += 1;
        continue;
      }

      if (now.getTime() - object.uploaded.getTime() < minAgeMs) {
        kept += 1;
        continue;
      }

      deleted += 1;
      if (!dryRun) {
        await input.bucket.delete(object.key);
      }
    }

    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return { scanned, deleted, kept, dryRun };
};
