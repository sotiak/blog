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
