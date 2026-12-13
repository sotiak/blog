import type { Draft } from "../../shared/contracts";
import { ApiClientError, api, getRevisionConflictDraft } from "../api";
import { listLocalAssets } from "../storage/asset-repository";
import {
  contentFromLocalDraft,
  localDraftFromServer,
  type DraftContent,
} from "../storage/draft-model";
import { applyFetchedDraft, applySyncSuccess } from "../storage/draft-record";
import {
  applyDraftMerge,
  getLocalDraft,
  listLocalDrafts,
  putLocalDraft,
  storeConflict,
} from "../storage/draft-repository";
import { describeApiError } from "./api-errors";
import { syncDraftAssets } from "./asset-sync";
import { planDraftMerge } from "./draft-merge";

/**
 * Draft synchronisation with D1 (spec §12, ADR 0014).
 *
 * Sync never writes to GitHub. Every mutation uses optimistic concurrency and a
 * 409 is surfaced as a manual conflict instead of being merged automatically.
 * Publication state is not touched here (ADR 0017).
 */

export type SyncOutcome =
  | { status: "synced"; revision: number; warnings: string[] }
  | { status: "conflict"; serverDraft: Draft }
  | { status: "offline" }
  | { status: "error"; message: string }
  | { status: "skipped" };

/** Returns whether the browser currently has network access. */
export const isOnline = (): boolean =>
  typeof navigator === "undefined" ? true : navigator.onLine;

const inFlightSyncs = new Map<string, Promise<SyncOutcome>>();

const runSyncDraft = async (draftId: string): Promise<SyncOutcome> => {
  const record = await getLocalDraft(draftId);
  if (!record) return { status: "skipped" };

  if (record.syncStatus === "conflict") {
    return { status: "skipped" };
  }

  if (!record.dirty) {
    if (record.syncStatus !== "synced") {
      await putLocalDraft({ ...record, syncStatus: "synced" });
    }
    return { status: "skipped" };
  }

  if (!isOnline()) {
    await putLocalDraft({ ...record, syncStatus: "offline" });
    return { status: "offline" };
  }

  await putLocalDraft({ ...record, syncStatus: "syncing", lastError: null });

  const assetResult = await syncDraftAssets(draftId);
  const warnings = [...assetResult.errors];

  const pendingSnapshot: DraftContent = contentFromLocalDraft(record);

  try {
    const response = await api.updateDraft(draftId, {
      expectedRevision: record.serverRevision,
      markdown: pendingSnapshot.markdown,
      frontmatter: pendingSnapshot.frontmatter,
    });

    const latest = (await getLocalDraft(draftId)) ?? record;
    await putLocalDraft(
      applySyncSuccess(latest, response.draft, pendingSnapshot),
    );

    return { status: "synced", revision: response.draft.revision, warnings };
  } catch (error) {
    const latest = (await getLocalDraft(draftId)) ?? record;
    const serverDraft = getRevisionConflictDraft(error);

    if (serverDraft) {
      await storeConflict(latest, serverDraft);
      return { status: "conflict", serverDraft };
    }

    if (error instanceof ApiClientError && error.code === "network_error") {
      await putLocalDraft({ ...latest, syncStatus: "offline" });
      return { status: "offline" };
    }

    const message = describeApiError(error);
    await putLocalDraft({
      ...latest,
      syncStatus: "error",
      lastError: message,
    });
    return { status: "error", message };
  }
};

/**
 * Syncs one draft.
 *
 * Concurrent calls for the same draft share a single request; the debounce
 * timer and a manual sync button must not race each other.
 */
export const syncDraft = (draftId: string): Promise<SyncOutcome> => {
  const existing = inFlightSyncs.get(draftId);
  if (existing) return existing;

  const promise = runSyncDraft(draftId).finally(() => {
    inFlightSyncs.delete(draftId);
  });

  inFlightSyncs.set(draftId, promise);
  return promise;
};

export type DraftListRefreshResult =
  | { status: "ok" }
  | { status: "offline" }
  | { status: "error"; message: string };

/** Fetches the server draft list and merges it into IndexedDB safely. */
export const refreshDraftList = async (): Promise<DraftListRefreshResult> => {
  if (!isOnline()) return { status: "offline" };

  try {
    const [response, localDrafts] = await Promise.all([
      api.listDrafts(),
      listLocalDrafts(),
    ]);
    await applyDraftMerge(planDraftMerge(localDrafts, response.drafts));
    return { status: "ok" };
  } catch (error) {
    const message = describeApiError(error);
    if (error instanceof ApiClientError && error.code === "network_error") {
      return { status: "offline" };
    }
    return { status: "error", message };
  }
};

/**
 * Ensures the local record has the full Markdown body.
 *
 * Summary-only records are completed from the server. Dirty local content is
 * never overwritten.
 */
export const loadDraftContent = async (
  draftId: string,
): Promise<{ ok: true } | { ok: false; message: string }> => {
  const local = await getLocalDraft(draftId);

  if (local?.contentLoaded && !local.dirty) return { ok: true };
  if (local?.dirty) return { ok: true };

  try {
    const response = await api.getDraft(draftId);
    const latest = (await getLocalDraft(draftId)) ?? local;
    await putLocalDraft(
      latest
        ? applyFetchedDraft(latest, response.draft)
        : localDraftFromServer(response.draft),
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, message: describeApiError(error) };
  }
};

export type BulkSyncResult = {
  synced: number;
  conflicts: number;
  errors: number;
  offline: boolean;
};

/** Syncs every dirty local draft (app start, reconnect, foreground, manual). */
export const syncAllPendingDrafts = async (): Promise<BulkSyncResult> => {
  const result: BulkSyncResult = {
    synced: 0,
    conflicts: 0,
    errors: 0,
    offline: false,
  };

  if (!isOnline()) {
    result.offline = true;
    return result;
  }

  const drafts = await listLocalDrafts();
  for (const draft of drafts) {
    if (draft.syncStatus === "conflict" || !draft.dirty) continue;

    const outcome = await syncDraft(draft.id);
    if (outcome.status === "synced") result.synced += 1;
    if (outcome.status === "conflict") result.conflicts += 1;
    if (outcome.status === "error") result.errors += 1;
    if (outcome.status === "offline") {
      result.offline = true;
      break;
    }
  }

  return result;
};

export type PublicationSyncResult =
  { ok: true } | { ok: false; message: string };

/**
 * Makes the draft ready for a publication intent: synced to D1 and all images
 * uploaded. Publication must never operate on unsynced content (spec §8.5).
 */
export const syncBeforePublication = async (
  draftId: string,
): Promise<PublicationSyncResult> => {
  if (!isOnline()) {
    return { ok: false, message: "オフラインのため公開できません。" };
  }

  const outcome = await syncDraft(draftId);
  if (outcome.status === "conflict") {
    return {
      ok: false,
      message: "同期の競合を解決してから公開してください。",
    };
  }

  if (outcome.status === "offline") {
    return { ok: false, message: "オフラインのため公開できません。" };
  }

  if (outcome.status === "error") {
    return {
      ok: false,
      message: `同期に失敗しました: ${outcome.message}`,
    };
  }

  const record = await getLocalDraft(draftId);
  if (!record) {
    return { ok: false, message: "下書きが見つかりません。" };
  }

  if (record.dirty || record.syncStatus === "conflict") {
    return {
      ok: false,
      message: "未同期の変更または競合があります。同期を完了してください。",
    };
  }

  const assets = await listLocalAssets(draftId);
  const unsynced = assets.filter(
    (asset) => asset.hasLocalBytes && asset.syncStatus !== "uploaded",
  );
  if (unsynced.length > 0) {
    return {
      ok: false,
      message: `画像をアップロードできませんでした: ${unsynced
        .map((asset) => asset.filename)
        .join(", ")}`,
    };
  }

  return { ok: true };
};
