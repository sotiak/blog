import type {
  Publication,
  PublicationAction,
  PublicationStage,
} from "../../shared/contracts";

/**
 * D1 Native API repository for publication records (spec §11.4).
 *
 * A publication is immutable with respect to its snapshot: `snapshot_key` and
 * `snapshot_hash` never change. Status and GitHub identifiers are updated as
 * the publication progresses.
 */

export type PublicationRow = {
  id: string;
  intent_id: string;
  draft_id: string;
  draft_revision: number;
  idempotency_key: string;
  action: string;
  snapshot_key: string;
  snapshot_hash: string;
  status: string;
  branch_name: string | null;
  commit_sha: string | null;
  pr_number: number | null;
  preview_url: string | null;
  merge_commit_sha: string | null;
  deployment_id: string | null;
  error_code: string | null;
  created_at: string;
  updated_at: string;
};

/** Maps a D1 row to the API publication shape. */
export const mapPublicationRow = (row: PublicationRow): Publication => ({
  id: row.id,
  intentId: row.intent_id,
  draftId: row.draft_id,
  draftRevision: row.draft_revision,
  idempotencyKey: row.idempotency_key,
  action: row.action as PublicationAction,
  snapshotKey: row.snapshot_key,
  snapshotHash: row.snapshot_hash,
  status: row.status as PublicationStage,
  branchName: row.branch_name,
  commitSha: row.commit_sha,
  prNumber: row.pr_number,
  previewUrl: row.preview_url,
  mergeCommitSha: row.merge_commit_sha,
  deploymentId: row.deployment_id,
  errorCode: row.error_code,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Loads a publication. */
export const getPublication = async (
  db: D1Database,
  id: string,
): Promise<Publication | null> => {
  const row = await db
    .prepare("SELECT * FROM publications WHERE id = ?1")
    .bind(id)
    .first<PublicationRow>();

  return row ? mapPublicationRow(row) : null;
};

/** Loads a publication by its intent (idempotent confirm handling). */
export const getPublicationByIntent = async (
  db: D1Database,
  intentId: string,
): Promise<Publication | null> => {
  const row = await db
    .prepare("SELECT * FROM publications WHERE intent_id = ?1")
    .bind(intentId)
    .first<PublicationRow>();

  return row ? mapPublicationRow(row) : null;
};

/** Lists publications for one draft, newest first. */
export const listPublicationsByDraft = async (
  db: D1Database,
  draftId: string,
): Promise<Publication[]> => {
  const { results } = await db
    .prepare(
      "SELECT * FROM publications WHERE draft_id = ?1 ORDER BY created_at DESC, id DESC",
    )
    .bind(draftId)
    .all<PublicationRow>();

  return results.map(mapPublicationRow);
};

/** Returns the latest publication for each draft id. */
export const listLatestPublicationsByDraftIds = async (
  db: D1Database,
  draftIds: readonly string[],
): Promise<Map<string, Publication>> => {
  const latest = new Map<string, Publication>();
  if (draftIds.length === 0) return latest;

  const placeholders = draftIds.map((_, index) => `?${index + 1}`).join(", ");
  const { results } = await db
    .prepare(
      `SELECT * FROM publications
       WHERE draft_id IN (${placeholders})
       ORDER BY created_at DESC, id DESC`,
    )
    .bind(...draftIds)
    .all<PublicationRow>();

  for (const row of results) {
    if (!latest.has(row.draft_id)) {
      latest.set(row.draft_id, mapPublicationRow(row));
    }
  }

  return latest;
};

/** Returns the latest publication for one draft. */
export const getLatestPublicationForDraft = async (
  db: D1Database,
  draftId: string,
): Promise<Publication | null> => {
  const row = await db
    .prepare(
      "SELECT * FROM publications WHERE draft_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .bind(draftId)
    .first<PublicationRow>();

  return row ? mapPublicationRow(row) : null;
};

/** Fields that may be updated as publication processing progresses. */
export type PublicationPatch = {
  status?: PublicationStage;
  branchName?: string | null;
  commitSha?: string | null;
  prNumber?: number | null;
  previewUrl?: string | null;
  mergeCommitSha?: string | null;
  deploymentId?: string | null;
  errorCode?: string | null;
};

const patchColumns: Readonly<Record<keyof PublicationPatch, string>> = {
  status: "status",
  branchName: "branch_name",
  commitSha: "commit_sha",
  prNumber: "pr_number",
  previewUrl: "preview_url",
  mergeCommitSha: "merge_commit_sha",
  deploymentId: "deployment_id",
  errorCode: "error_code",
};

/** Updates mutable publication fields. Snapshot fields are never updated. */
export const updatePublication = async (
  db: D1Database,
  id: string,
  patch: PublicationPatch,
  updatedAt: string,
): Promise<void> => {
  const entries = Object.entries(patch).filter(
    ([, value]) => value !== undefined,
  ) as Array<[keyof PublicationPatch, string | number | null]>;

  if (entries.length === 0) return;

  const assignments = entries
    .map(([key], index) => `${patchColumns[key]} = ?${index + 2}`)
    .join(", ");
  const values = entries.map(([, value]) => value);

  await db
    .prepare(
      `UPDATE publications SET ${assignments}, updated_at = ?${entries.length + 2} WHERE id = ?1`,
    )
    .bind(id, ...values, updatedAt)
    .run();
};
