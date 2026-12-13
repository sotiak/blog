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
