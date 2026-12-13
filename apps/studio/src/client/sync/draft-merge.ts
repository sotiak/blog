import type { DraftSummary } from "../../shared/contracts";
import type { LocalDraft } from "../storage/draft-model";

/**
 * Merge planning for the draft list (spec §12, ADR 0014).
 *
 * The server list is authoritative for existence, but a local draft that has
 * unsynced or conflicting changes must never be overwritten silently. The
 * planner returns decisions only; the caller applies them to IndexedDB.
 */

export type DraftMergeReason = "dirty" | "conflict" | "local-newer";

export type DraftMergeDecision =
  | { kind: "insert"; summary: DraftSummary }
  | {
      kind: "refresh";
      summary: DraftSummary;
      /** True when the local body is stale and must be fetched on open. */
      reloadContent: boolean;
    }
  | { kind: "keep-local"; summary: DraftSummary; reason: DraftMergeReason };

const latestPublicationChanged = (
  record: LocalDraft,
  summary: DraftSummary,
): boolean => {
  const left = record.latestPublication;
  const right = summary.latestPublication;
  if (left === null || right === null) return left !== right;
  return (
    left.id !== right.id ||
    left.stage !== right.stage ||
    left.draftRevision !== right.draftRevision ||
    left.updatedAt !== right.updatedAt
  );
};

/** Plans how each server summary should be merged into the local store. */
export const planDraftMerge = (
  localDrafts: readonly LocalDraft[],
  serverSummaries: readonly DraftSummary[],
): DraftMergeDecision[] => {
  const localById = new Map(localDrafts.map((record) => [record.id, record]));
  const decisions: DraftMergeDecision[] = [];

  for (const summary of serverSummaries) {
    const local = localById.get(summary.id);

    if (!local) {
      decisions.push({ kind: "insert", summary });
      continue;
    }

    if (local.syncStatus === "conflict") {
      decisions.push({ kind: "keep-local", summary, reason: "conflict" });
      continue;
    }

    if (local.dirty) {
      decisions.push({ kind: "keep-local", summary, reason: "dirty" });
      continue;
    }

    if (local.serverRevision > summary.revision) {
      decisions.push({ kind: "keep-local", summary, reason: "local-newer" });
      continue;
    }

    const reloadContent =
      summary.revision > local.serverRevision ||
      !local.contentLoaded ||
      latestPublicationChanged(local, summary);

    if (reloadContent) {
      decisions.push({
        kind: "refresh",
        summary,
        reloadContent: summary.revision > local.serverRevision,
      });
    }
  }

  return decisions;
};
