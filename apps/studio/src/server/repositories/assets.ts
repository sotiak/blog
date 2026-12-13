import type { Asset } from "../../shared/contracts";

/**
 * D1 Native API repository for draft asset metadata (spec §11.2).
 *
 * Image bytes live in R2; this table only tracks metadata and object keys.
 */

export type AssetRow = {
  id: string;
  draft_id: string;
  object_key: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
};

/** Maps a D1 row to the API asset shape. */
export const mapAssetRow = (row: AssetRow): Asset => ({
  id: row.id,
  draftId: row.draft_id,
  objectKey: row.object_key,
  filename: row.filename,
  contentType: row.content_type as Asset["contentType"],
  size: row.size,
  createdAt: row.created_at,
});

/** Lists assets for a draft. */
export const listAssets = async (
  db: D1Database,
  draftId: string,
): Promise<Asset[]> => {
  const { results } = await db
    .prepare(
      "SELECT * FROM assets WHERE draft_id = ?1 ORDER BY created_at ASC, id ASC",
    )
    .bind(draftId)
    .all<AssetRow>();

  return results.map(mapAssetRow);
};

/** Loads a single asset. */
export const getAsset = async (
  db: D1Database,
  draftId: string,
  assetId: string,
): Promise<Asset | null> => {
  const row = await db
    .prepare("SELECT * FROM assets WHERE id = ?1 AND draft_id = ?2")
    .bind(assetId, draftId)
    .first<AssetRow>();

  return row ? mapAssetRow(row) : null;
};

/** Finds an asset in a draft by its file name (used to resolve Markdown refs). */
export const getAssetByFilename = async (
  db: D1Database,
  draftId: string,
  filename: string,
): Promise<Asset | null> => {
  const row = await db
    .prepare(
      "SELECT * FROM assets WHERE draft_id = ?1 AND filename = ?2 LIMIT 1",
    )
    .bind(draftId, filename)
    .first<AssetRow>();

  return row ? mapAssetRow(row) : null;
};

/** Inserts asset metadata. */
export const insertAsset = async (
  db: D1Database,
  asset: Asset & { objectKey: string },
): Promise<void> => {
  await db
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
};

/** Deletes asset metadata and returns the deleted row count. */
export const deleteAssetRow = async (
  db: D1Database,
  draftId: string,
  assetId: string,
): Promise<number> => {
  const result = await db
    .prepare("DELETE FROM assets WHERE id = ?1 AND draft_id = ?2")
    .bind(assetId, draftId)
    .run();

  return result.meta.changes ?? 0;
};

/** Lists every known asset object key (orphan cleanup). */
export const listAllObjectKeys = async (db: D1Database): Promise<string[]> => {
  const { results } = await db
    .prepare("SELECT object_key FROM assets")
    .all<{ object_key: string }>();

  return results.map((row) => row.object_key);
};

/** Counts assets per draft (deleted-draft cleanup diagnostics). */
export const countAssetsForDraft = async (
  db: D1Database,
  draftId: string,
): Promise<number> => {
  const row = await db
    .prepare("SELECT COUNT(*) AS count FROM assets WHERE draft_id = ?1")
    .bind(draftId)
    .first<{ count: number }>();

  return row?.count ?? 0;
};
