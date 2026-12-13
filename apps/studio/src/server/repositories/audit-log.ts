/**
 * Audit log repository (spec §17.1).
 *
 * Records identifiers, hashes and results only. Never store draft content,
 * tokens or private keys.
 */

export type AuditLogEntry = {
  id: string;
  actorId: string;
  action: string;
  draftId: string;
  draftRevision: number;
  snapshotHash: string;
  result: "started" | "succeeded" | "failed" | "cancelled";
  commitSha: string | null;
  prNumber: number | null;
  errorCode: string | null;
  createdAt: string;
};

/** Inserts an audit log entry. */
export const insertAuditLog = async (
  db: D1Database,
  entry: AuditLogEntry,
): Promise<void> => {
  await db
    .prepare(
      `INSERT INTO audit_logs
         (id, actor_id, action, draft_id, draft_revision, snapshot_hash,
          result, commit_sha, pr_number, error_code, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
    .bind(
      entry.id,
      entry.actorId,
      entry.action,
      entry.draftId,
      entry.draftRevision,
      entry.snapshotHash,
      entry.result,
      entry.commitSha,
      entry.prNumber,
      entry.errorCode,
      entry.createdAt,
    )
    .run();
};

/** Lists recent audit entries for a draft (diagnostics only). */
export const listAuditLogsForDraft = async (
  db: D1Database,
  draftId: string,
  limit = 20,
): Promise<AuditLogEntry[]> => {
  const { results } = await db
    .prepare(
      `SELECT id, actor_id, action, draft_id, draft_revision, snapshot_hash,
              result, commit_sha, pr_number, error_code, created_at
       FROM audit_logs
       WHERE draft_id = ?1
       ORDER BY created_at DESC
       LIMIT ?2`,
    )
    .bind(draftId, limit)
    .all<{
      id: string;
      actor_id: string;
      action: string;
      draft_id: string;
      draft_revision: number;
      snapshot_hash: string;
      result: string;
      commit_sha: string | null;
      pr_number: number | null;
      error_code: string | null;
      created_at: string;
    }>();

  return results.map((row) => ({
    id: row.id,
    actorId: row.actor_id,
    action: row.action,
    draftId: row.draft_id,
    draftRevision: row.draft_revision,
    snapshotHash: row.snapshot_hash,
    // Stored values are constrained by the writer; keep the cast local.
    result: row.result as AuditLogEntry["result"],
    commitSha: row.commit_sha,
    prNumber: row.pr_number,
    errorCode: row.error_code,
    createdAt: row.created_at,
  }));
};
