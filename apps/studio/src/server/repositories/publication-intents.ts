import type { PublicationIntent } from "../../shared/contracts";

/**
 * D1 Native API repository for publication intents (spec §11.3).
 *
 * The intent is the approval record. Confirmation consumes it atomically with
 * the publication insert so an intent can never create two publications.
 */

export type PublicationIntentRow = {
  id: string;
  draft_id: string;
  draft_revision: number;
  actor_id: string;
  action: string;
  snapshot_key: string;
  snapshot_hash: string;
  target_branch: string;
  expected_head_sha: string | null;
  expires_at: string;
  confirmed_at: string | null;
  consumed_at: string | null;
  created_at: string;
};

/** Maps a D1 row to the API intent shape. */
export const mapIntentRow = (row: PublicationIntentRow): PublicationIntent => ({
  id: row.id,
  draftId: row.draft_id,
  draftRevision: row.draft_revision,
  actorId: row.actor_id,
  action: row.action as PublicationIntent["action"],
  snapshotKey: row.snapshot_key,
  snapshotHash: row.snapshot_hash,
  targetBranch: row.target_branch,
  expectedHeadSha: row.expected_head_sha,
  expiresAt: row.expires_at,
  confirmedAt: row.confirmed_at,
  consumedAt: row.consumed_at,
  createdAt: row.created_at,
});

/** Inserts a new publication intent. */
export const insertIntent = async (
  db: D1Database,
  intent: PublicationIntent,
): Promise<void> => {
  await db
    .prepare(
      `INSERT INTO publication_intents
         (id, draft_id, draft_revision, actor_id, action, snapshot_key,
          snapshot_hash, target_branch, expected_head_sha, expires_at,
          confirmed_at, consumed_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
    )
    .bind(
      intent.id,
      intent.draftId,
      intent.draftRevision,
      intent.actorId,
      intent.action,
      intent.snapshotKey,
      intent.snapshotHash,
      intent.targetBranch,
      intent.expectedHeadSha,
      intent.expiresAt,
      intent.confirmedAt,
      intent.consumedAt,
      intent.createdAt,
    )
    .run();
};

/** Loads an intent. */
export const getIntent = async (
  db: D1Database,
  id: string,
): Promise<PublicationIntent | null> => {
  const row = await db
    .prepare("SELECT * FROM publication_intents WHERE id = ?1")
    .bind(id)
    .first<PublicationIntentRow>();

  return row ? mapIntentRow(row) : null;
};

/** Outcome of an atomic intent consumption attempt. */
export type ConsumeIntentResult =
  | { kind: "created"; publicationId: string }
  | { kind: "not_found" }
  | { kind: "expired" }
  | { kind: "already_consumed"; publicationId: string | null }
  | { kind: "race" };

/**
 * Atomically consumes an intent and inserts its publication.
 *
 * D1 `batch()` executes as a transaction. The insert only proceeds when the
 * intent is marked as consumed inside the same transaction, and the unique
 * `intent_id` constraint makes duplicate consumption impossible.
 */
export const consumeIntentAndCreatePublication = async (
  db: D1Database,
  input: {
    intentId: string;
    publicationId: string;
    idempotencyKey: string;
    status: string;
    branchName: string | null;
    now: string;
  },
): Promise<ConsumeIntentResult> => {
  const update = db
    .prepare(
      `UPDATE publication_intents
       SET confirmed_at = ?2, consumed_at = ?2
       WHERE id = ?1 AND consumed_at IS NULL AND expires_at > ?2`,
    )
    .bind(input.intentId, input.now);

  const insert = db
    .prepare(
      `INSERT INTO publications
         (id, intent_id, draft_id, draft_revision, idempotency_key, action,
          snapshot_key, snapshot_hash, status, branch_name, created_at, updated_at)
       SELECT ?1, p.id, p.draft_id, p.draft_revision, ?2, p.action,
              p.snapshot_key, p.snapshot_hash, ?3, ?4, ?5, ?5
       FROM publication_intents p
       WHERE p.id = ?6 AND p.consumed_at IS NOT NULL`,
    )
    .bind(
      input.publicationId,
      input.idempotencyKey,
      input.status,
      input.branchName,
      input.now,
      input.intentId,
    );

  try {
    const results = await db.batch([update, insert]);
    const updateChanges = results[0]?.meta.changes ?? 0;
    const insertChanges = results[1]?.meta.changes ?? 0;

    if (updateChanges === 1 && insertChanges === 1) {
      return { kind: "created", publicationId: input.publicationId };
    }
  } catch {
    // A concurrent confirm may have inserted the publication first; the unique
    // constraint aborts the whole batch. Fall through to the lookup below.
  }

  const intent = await getIntent(db, input.intentId);
  if (!intent) {
    return { kind: "not_found" };
  }

  if (intent.consumedAt) {
    const existing = await db
      .prepare("SELECT id FROM publications WHERE intent_id = ?1")
      .bind(input.intentId)
      .first<{ id: string }>();

    return {
      kind: "already_consumed",
      publicationId: existing?.id ?? null,
    };
  }

  if (intent.expiresAt <= input.now) {
    return { kind: "expired" };
  }

  return { kind: "race" };
};
