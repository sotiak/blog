import type {
  Draft,
  PublicationStatusResponse,
  PublicationSummary,
} from "../../shared/contracts";
import {
  contentFromLocalDraft,
  draftContentsEqual,
  type DraftContent,
  type LocalDraft,
} from "./draft-model";

/**
 * Pure transitions for the local draft record.
 *
 * Keeping these pure makes the sync state machine testable without IndexedDB
 * and makes "no writes on load" trivial to verify: opening a draft only calls
 * `localDraftFromServer`, never `applyLocalEdit`.
 */

/** Applies an explicit user edit to the local record. */
export const applyLocalEdit = (
  record: LocalDraft,
  content: DraftContent,
  now: string = new Date().toISOString(),
): LocalDraft => ({
  ...record,
  markdown: content.markdown,
  frontmatter: content.frontmatter,
  localRevision: record.localRevision + 1,
  dirty: true,
  syncStatus: "saved_locally",
  lastError: null,
  updatedAt: now,
  contentLoaded: true,
});

/** Marks a draft as being synced. */
export const beginSync = (record: LocalDraft): LocalDraft => ({
  ...record,
  syncStatus: "syncing",
  lastError: null,
});

const withServerMetadata = (record: LocalDraft, draft: Draft): LocalDraft => ({
  ...record,
  serverRevision: draft.revision,
  baseCommitSha: draft.baseCommitSha,
  baseBlobSha: draft.baseBlobSha,
  contentLoaded: true,
});

/**
 * Applies a successful D1 update.
 *
 * `syncedContent` is the content that was sent. When the user edited while the
 * request was in flight the record stays dirty and a follow-up sync is needed;
 * otherwise it becomes clean.
 */
export const applySyncSuccess = (
  record: LocalDraft,
  draft: Draft,
  syncedContent: DraftContent,
  now: string = new Date().toISOString(),
): LocalDraft => {
  const updated = withServerMetadata(record, draft);

  if (!draftContentsEqual(contentFromLocalDraft(record), syncedContent)) {
    return {
      ...updated,
      dirty: true,
      syncStatus: "saved_locally",
      lastSyncedAt: now,
    };
  }

  return {
    ...updated,
    dirty: false,
    syncStatus: "synced",
    lastError: null,
    lastSyncedAt: now,
    updatedAt: draft.updatedAt,
  };
};

/** Marks a draft as offline; local changes are kept. */
export const applySyncOffline = (record: LocalDraft): LocalDraft => ({
  ...record,
  syncStatus: "offline",
});

/** Marks a failed sync, keeping local changes. */
export const applySyncError = (
  record: LocalDraft,
  message: string,
): LocalDraft => ({
  ...record,
  syncStatus: "error",
  lastError: message,
});

/**
 * Applies a 409 revision conflict.
 *
 * The local content is never merged or overwritten automatically (ADR 0014).
 */
export const applySyncConflict = (
  record: LocalDraft,
  serverDraft: Draft,
): LocalDraft => ({
  ...record,
  serverRevision: serverDraft.revision,
  syncStatus: "conflict",
  dirty: true,
  lastError: "別の端末で更新されたため同期できませんでした。",
});

/** Updates the latest publication summary without touching draft content. */
export const applyPublicationSummary = (
  record: LocalDraft,
  summary: PublicationSummary | null,
): LocalDraft => ({
  ...record,
  latestPublication: summary,
});

/** Applies publication tracking (stage and revision tracking) to a record. */
export const applyPublicationTracking = (
  record: LocalDraft,
  status: PublicationStatusResponse,
): LocalDraft => {
  const publication = status.publication;
  const summary: PublicationSummary = {
    id: publication.id,
    draftId: publication.draftId,
    action: publication.action,
    stage: publication.status,
    draftRevision: publication.draftRevision,
    branchName: publication.branchName,
    commitSha: publication.commitSha,
    prNumber: publication.prNumber,
    previewUrl: publication.previewUrl,
    updatedAt: publication.updatedAt,
  };

  return {
    ...record,
    latestPublication: summary,
    committedRevision: status.revisions.committedRevision,
    previewRevision: status.revisions.previewRevision,
    publishedRevision: status.revisions.publishedRevision,
  };
};

/** Clears a stale draft body flag after fetching the full draft from the server. */
export const applyFetchedDraft = (
  record: LocalDraft,
  draft: Draft,
): LocalDraft => ({
  ...record,
  ...withServerMetadata(record, draft),
  frontmatter:
    record.dirty || record.syncStatus === "conflict"
      ? record.frontmatter
      : draft.frontmatter,
  markdown:
    record.dirty || record.syncStatus === "conflict"
      ? record.markdown
      : draft.markdown,
});
