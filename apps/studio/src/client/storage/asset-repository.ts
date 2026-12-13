import type { Asset } from "../../shared/contracts";
import { db } from "./db";
import type { LocalAsset, LocalAssetSyncStatus } from "./draft-model";

/**
 * IndexedDB operations for draft images.
 *
 * Image bytes stay local until they are uploaded to the private R2 bucket. The
 * file name is the Markdown reference (`./<filename>`), so local and server
 * records are matched by name.
 */

type NewLocalAsset = {
  draftId: string;
  filename: string;
  contentType: string;
  size: number;
  blob: Blob;
};

/** Lists locally known images for a draft. */
export const listLocalAssets = async (draftId: string): Promise<LocalAsset[]> =>
  db.assets.where("draftId").equals(draftId).toArray();

/** Adds a locally stored image. */
export const addLocalAsset = async (
  input: NewLocalAsset,
): Promise<LocalAsset> => {
  const now = new Date().toISOString();
  const record: LocalAsset = {
    draftId: input.draftId,
    filename: input.filename,
    contentType: input.contentType,
    size: input.size,
    blob: input.blob,
    syncStatus: "pending",
    hasLocalBytes: true,
    remoteAssetId: null,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };

  const id = await db.assets.add(record);
  return { ...record, id: Number(id) };
};

/** Patches a local image record. */
export const updateLocalAsset = async (
  assetId: number,
  patch: Partial<
    Pick<LocalAsset, "syncStatus" | "remoteAssetId" | "lastError" | "filename">
  >,
): Promise<void> => {
  await db.assets.update(assetId, {
    ...patch,
    updatedAt: new Date().toISOString(),
  });
};

/** Returns the local images that still need to be uploaded. */
export const listPendingAssets = async (
  draftId: string,
): Promise<LocalAsset[]> =>
  (await listLocalAssets(draftId)).filter(
    (asset) => asset.hasLocalBytes && asset.syncStatus !== "uploaded",
  );

const serverAssetToLocal = (asset: Asset): LocalAsset => ({
  draftId: asset.draftId,
  filename: asset.filename,
  contentType: asset.contentType,
  size: asset.size,
  blob: new Blob([], { type: asset.contentType }),
  syncStatus: "uploaded" as LocalAssetSyncStatus,
  hasLocalBytes: false,
  remoteAssetId: asset.id,
  lastError: null,
  createdAt: asset.createdAt,
  updatedAt: asset.createdAt,
});

/**
 * Merges the server asset list into IndexedDB.
 *
 * Server-only assets are recorded without bytes so their names participate in
 * uniqueness checks. Local records are never removed: a pending upload that the
 * server does not know about yet must survive.
 */
export const mergeServerAssets = async (
  draftId: string,
  serverAssets: readonly Asset[],
): Promise<void> => {
  const local = await listLocalAssets(draftId);
  const localByRemoteId = new Map(
    local
      .filter((asset) => asset.remoteAssetId !== null)
      .map((asset) => [asset.remoteAssetId, asset]),
  );
  const localByName = new Map(local.map((asset) => [asset.filename, asset]));

  await db.transaction("rw", db.assets, async () => {
    for (const asset of serverAssets) {
      if (localByRemoteId.has(asset.id) || localByName.has(asset.filename)) {
        continue;
      }

      await db.assets.add(serverAssetToLocal(asset));
    }
  });
};
