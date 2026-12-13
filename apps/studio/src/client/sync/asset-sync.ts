import { api } from "../api";
import {
  listPendingAssets,
  mergeServerAssets,
  updateLocalAsset,
} from "../storage/asset-repository";
import type { LocalAsset } from "../storage/draft-model";
import { describeApiError } from "./api-errors";

/**
 * Uploads draft images to the private storage before the draft itself is
 * synced, so a publication intent can always resolve every Markdown image
 * reference. Upload failures never discard the local blob; they are retried on
 * the next sync.
 */

export type AssetSyncResult = {
  uploaded: number;
  errors: string[];
};

const buildUploadFile = (asset: LocalAsset): File =>
  new File([asset.blob], asset.filename, { type: asset.contentType });

/** Uploads one locally stored image and records the result on the record. */
export const uploadLocalAsset = async (
  asset: LocalAsset,
): Promise<{ ok: true } | { ok: false; message: string }> => {
  if (asset.id === undefined) {
    return { ok: false, message: "ローカル画像レコードが不正です。" };
  }

  await updateLocalAsset(asset.id, {
    syncStatus: "uploading",
    lastError: null,
  });

  try {
    const response = await api.uploadAsset(
      asset.draftId,
      buildUploadFile(asset),
    );
    await updateLocalAsset(asset.id, {
      syncStatus: "uploaded",
      remoteAssetId: response.asset.id,
      lastError: null,
    });
    return { ok: true };
  } catch (error) {
    const message = describeApiError(error);
    await updateLocalAsset(asset.id, {
      syncStatus: "error",
      lastError: message,
    });
    return { ok: false, message };
  }
};

/**
 * Refreshes the server asset list and uploads every pending local image.
 *
 * Callers must check connectivity before invoking this; failures are recorded
 * per asset and retried by the next sync.
 */
export const syncDraftAssets = async (
  draftId: string,
): Promise<AssetSyncResult> => {
  const errors: string[] = [];
  let uploaded = 0;

  try {
    const response = await api.listAssets(draftId);
    await mergeServerAssets(draftId, response.assets);
  } catch (error) {
    // A failed listing is not fatal: pending assets can still be uploaded.
    errors.push(describeApiError(error));
  }

  const pending = await listPendingAssets(draftId);
  for (const asset of pending) {
    const result = await uploadLocalAsset(asset);
    if (result.ok) {
      uploaded += 1;
    } else {
      errors.push(`${asset.filename}: ${result.message}`);
    }
  }

  return { uploaded, errors };
};
