import { isPostContentPath } from "@blog/content/paths";
import { z } from "zod";
import {
  PUBLICATION_ACTIONS,
  SNAPSHOT_VERSION,
} from "../../../shared/contracts";
import { badRequest, internalError } from "../../lib/errors";
import { hashSnapshotPayload, sha256Hex, toBase64 } from "../../lib/hash";

/**
 * Immutable publication snapshots stored in private R2 (spec §11.4).
 *
 * The snapshot JSON references per-file objects under a per-intent prefix.
 * Neither the JSON nor the file objects are ever overwritten, so an approved
 * snapshot can always be re-read and verified by hash.
 */

export const snapshotFileSchema = z.object({
  path: z.string().min(1),
  objectKey: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().nonnegative(),
  contentType: z.string().optional(),
});

export const snapshotPayloadSchema = z.object({
  version: z.literal(SNAPSHOT_VERSION),
  intentId: z.string().min(1),
  draftId: z.string().min(1),
  draftRevision: z.number().int().nonnegative(),
  action: z.enum(PUBLICATION_ACTIONS),
  createdAt: z.string().min(1),
  files: z.array(snapshotFileSchema).min(1),
});

export type SnapshotPayload = z.infer<typeof snapshotPayloadSchema>;
export type SnapshotFile = SnapshotPayload["files"][number];

/** A file to include in a new snapshot. */
export type SnapshotFileInput = {
  /** Repository-relative path (content/posts/...). */
  path: string;
  bytes: Uint8Array;
  contentType?: string;
};

const prefixFor = (intentId: string): string =>
  `publication-snapshots/${intentId}`;

/** Returns the R2 key of the snapshot manifest. */
export const snapshotKeyFor = (intentId: string): string =>
  `${prefixFor(intentId)}/snapshot.json`;

/** Writes an immutable snapshot and returns its key and hash. */
export const writeSnapshot = async (input: {
  bucket: R2Bucket;
  intentId: string;
  draftId: string;
  draftRevision: number;
  action: SnapshotPayload["action"];
  files: readonly SnapshotFileInput[];
  now: string;
}): Promise<{
  snapshotKey: string;
  snapshotHash: string;
  payload: SnapshotPayload;
}> => {
  if (input.files.length === 0) {
    throw badRequest("A publication snapshot must contain at least one file.");
  }

  const prefix = prefixFor(input.intentId);
  const files: SnapshotFile[] = [];

  for (const [index, file] of input.files.entries()) {
    if (!isPostContentPath(file.path)) {
      throw badRequest(`Disallowed publication path: ${file.path}`);
    }

    const digest = await sha256Hex(file.bytes);
    const objectKey = `${prefix}/files/${index}`;
    await input.bucket.put(objectKey, file.bytes, {
      customMetadata: { sha256: digest, path: file.path },
      ...(file.contentType
        ? { httpMetadata: { contentType: file.contentType } }
        : {}),
    });

    files.push({
      path: file.path,
      objectKey,
      sha256: digest,
      size: file.bytes.byteLength,
      ...(file.contentType ? { contentType: file.contentType } : {}),
    });
  }

  const payload: SnapshotPayload = {
    version: SNAPSHOT_VERSION,
    intentId: input.intentId,
    draftId: input.draftId,
    draftRevision: input.draftRevision,
    action: input.action,
    createdAt: input.now,
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
  };

  const snapshotHash = await hashSnapshotPayload(payload);
  const snapshotKey = snapshotKeyFor(input.intentId);

  await input.bucket.put(snapshotKey, JSON.stringify(payload), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { sha256: snapshotHash },
  });

  return { snapshotKey, snapshotHash, payload };
};

/** Loads and verifies a snapshot manifest against an expected hash. */
export const loadSnapshot = async (input: {
  bucket: R2Bucket;
  snapshotKey: string;
  expectedHash: string;
}): Promise<SnapshotPayload> => {
  const object = await input.bucket.get(input.snapshotKey);
  if (!object) {
    throw internalError("Publication snapshot is missing.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(await object.text());
  } catch {
    throw internalError("Publication snapshot could not be parsed.");
  }

  const payload = snapshotPayloadSchema.safeParse(parsed);
  if (!payload.success) {
    throw internalError("Publication snapshot is malformed.");
  }

  const actualHash = await hashSnapshotPayload(payload.data);
  if (actualHash !== input.expectedHash) {
    throw internalError("Publication snapshot integrity check failed.");
  }

  return payload.data;
};

/** A snapshot file with its bytes loaded from R2. */
export type LoadedSnapshotFile = {
  path: string;
  bytes: Uint8Array;
  base64: string;
  contentType?: string;
};

/** Loads and verifies every file referenced by a snapshot. */
export const loadSnapshotFiles = async (input: {
  bucket: R2Bucket;
  payload: SnapshotPayload;
}): Promise<LoadedSnapshotFile[]> => {
  const files: LoadedSnapshotFile[] = [];

  for (const file of input.payload.files) {
    const object = await input.bucket.get(file.objectKey);
    if (!object) {
      throw internalError("Publication snapshot file is missing.");
    }

    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.byteLength !== file.size) {
      throw internalError("Publication snapshot file size check failed.");
    }

    const digest = await sha256Hex(bytes);
    if (digest !== file.sha256) {
      throw internalError("Publication snapshot file integrity check failed.");
    }

    files.push({
      path: file.path,
      bytes,
      base64: toBase64(bytes),
      ...(file.contentType ? { contentType: file.contentType } : {}),
    });
  }

  return files;
};
