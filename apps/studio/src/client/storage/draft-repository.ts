import type { Draft } from "../../shared/contracts";
import type { DraftMergeDecision } from "../sync/draft-merge";
import { db } from "./db";
import {
  localDraftFromServer,
  localDraftFromSummary,
  type ConflictRecord,
  type DraftContent,
  type LocalDraft,
} from "./draft-model";
import { applyLocalEdit, applySyncConflict } from "./draft-record";

/**
 * IndexedDB operations for local drafts.
 *
 * All functions are idempotent reads/writes of one or more records; policy
 * decisions live in `storage/draft-record.ts` and `sync/draft-merge.ts`.
 */

/** Lists local drafts, most recently edited first. */
export const listLocalDrafts = async (): Promise<LocalDraft[]> =>
  db.drafts.orderBy("updatedAt").reverse().toArray();

/** Loads one local draft. */
export const getLocalDraft = async (
  draftId: string,
): Promise<LocalDraft | undefined> => db.drafts.get(draftId);

/** Writes a local draft record. */
export const putLocalDraft = async (record: LocalDraft): Promise<void> => {
  await db.drafts.put(record);
};

/** Removes a local draft and its images and conflict record. */
export const deleteLocalDraft = async (draftId: string): Promise<void> => {
  await db.transaction("rw", db.drafts, db.assets, db.conflicts, async () => {
    await db.assets.where("draftId").equals(draftId).delete();
    await db.conflicts.delete(draftId);
    await db.drafts.delete(draftId);
  });
};

/** Stores a newly created server draft locally. */
export const storeCreatedDraft = async (draft: Draft): Promise<LocalDraft> => {
  const record = localDraftFromServer(draft);
  await db.drafts.put(record);
  return record;
};

/**
 * Persists an explicit user edit.
 *
 * This is the only write path for draft content in the whole client: it is
 * invoked from the editor's debounced autosave, never from a load effect.
 */
export const saveLocalContent = async (
  draftId: string,
  content: DraftContent,
  now: string = new Date().toISOString(),
): Promise<LocalDraft | undefined> =>
  db.transaction("rw", db.drafts, async () => {
    const record = await db.drafts.get(draftId);
    if (!record) return undefined;

    const updated = applyLocalEdit(record, content, now);
    await db.drafts.put(updated);
    return updated;
  });

/** Applies the decisions of a server draft-list fetch to the local store. */
export const applyDraftMerge = async (
  decisions: readonly DraftMergeDecision[],
): Promise<void> => {
  await db.transaction("rw", db.drafts, async () => {
    for (const decision of decisions) {
      if (decision.kind === "insert") {
        const existing = await db.drafts.get(decision.summary.id);
        if (!existing) {
          await db.drafts.put(localDraftFromSummary(decision.summary));
        }
        continue;
      }

      if (decision.kind === "refresh") {
        const existing = await db.drafts.get(decision.summary.id);
        if (!existing) {
          await db.drafts.put(localDraftFromSummary(decision.summary));
          continue;
        }

        await db.drafts.put({
          ...existing,
          frontmatter: decision.summary.frontmatter,
          serverRevision: decision.summary.revision,
          updatedAt: decision.summary.updatedAt,
          latestPublication: decision.summary.latestPublication,
          contentLoaded: decision.reloadContent
            ? false
            : existing.contentLoaded,
        });
        continue;
      }

      // Conflict: never overwrite local content, but keep publication metadata
      // in sync because it is independent from the draft body (ADR 0017).
      const existing = await db.drafts.get(decision.summary.id);
      if (existing) {
        await db.drafts.put({
          ...existing,
          latestPublication: decision.summary.latestPublication,
        });
      }
    }
  });
};

/** Stores a revision conflict without losing either version. */
export const storeConflict = async (
  record: LocalDraft,
  serverDraft: Draft,
  now: string = new Date().toISOString(),
): Promise<void> => {
  const conflict: ConflictRecord = {
    draftId: record.id,
    localMarkdown: record.markdown,
    localFrontmatter: record.frontmatter,
    localRevision: record.localRevision,
    server: serverDraft,
    detectedAt: now,
  };

  await db.transaction("rw", db.drafts, db.conflicts, async () => {
    await db.conflicts.put(conflict);
    await db.drafts.put(applySyncConflict(record, serverDraft));
  });
};

/** Loads the unresolved conflict for a draft. */
export const getConflict = async (
  draftId: string,
): Promise<ConflictRecord | undefined> => db.conflicts.get(draftId);

/**
 * Resolves a conflict by discarding local changes and adopting the server
 * version (explicit user action only).
 */
export const adoptServerVersion = async (
  draftId: string,
): Promise<LocalDraft | undefined> =>
  db.transaction("rw", db.drafts, db.conflicts, async () => {
    const conflict = await db.conflicts.get(draftId);
    const existing = await db.drafts.get(draftId);
    if (!conflict || !existing) return undefined;

    const adopted: LocalDraft = {
      ...localDraftFromServer(conflict.server),
      latestPublication: existing.latestPublication,
      previewRevision: existing.previewRevision,
      publishedRevision: existing.publishedRevision,
      committedRevision: existing.committedRevision,
    };

    await db.drafts.put(adopted);
    await db.conflicts.delete(draftId);
    return adopted;
  });

/**
 * Resolves a conflict by retrying the local version on top of the server
 * revision (the next sync overwrites the server content after user approval).
 *
 * The same transition is used when the user chooses to edit the body in source
 * mode first: the local content is kept and the next sync retries against the
 * revision that was observed in the conflict.
 */
export const prepareLocalRetry = async (
  draftId: string,
): Promise<LocalDraft | undefined> =>
  db.transaction("rw", db.drafts, db.conflicts, async () => {
    const conflict = await db.conflicts.get(draftId);
    const existing = await db.drafts.get(draftId);
    if (!conflict || !existing) return undefined;

    const updated: LocalDraft = {
      ...existing,
      serverRevision: conflict.server.revision,
      syncStatus: "saved_locally",
      dirty: true,
      lastError: null,
    };

    await db.drafts.put(updated);
    await db.conflicts.delete(draftId);
    return updated;
  });
