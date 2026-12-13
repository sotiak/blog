import { parsePostSource } from "@blog/content";
import { BASE_BRANCH, type Publication } from "../../../shared/contracts";
import {
  advancePublicationStage,
  InvalidPublicationTransitionError,
  isTerminalStage,
  type PublicationEvent,
} from "../../../shared/publication-state";
import { internalError } from "../../lib/errors";
import { gitBlobSha } from "../../lib/hash";
import { log } from "../../lib/logger";
import { decodeUtf8 } from "../../lib/text";
import { insertAuditLog } from "../../repositories/audit-log";
import { getIntent } from "../../repositories/publication-intents";
import {
  getPublication,
  updatePublication,
  type PublicationPatch,
} from "../../repositories/publications";
import { GitHubError } from "../github/types";
import { assertStudioBranch } from "./branch";
import type { PublicationContext } from "./context";
import { buildPullRequestBody, commitHeadline } from "./intents";
import {
  loadSnapshot,
  loadSnapshotFiles,
  type LoadedSnapshotFile,
} from "./snapshots";

/**
 * Publication processor: executes the GitHub writes for an approved snapshot
 * (commit -> draft PR -> ready for review -> auto merge). The snapshot is the
 * only content source, and the approved head SHA is re-checked before writes.
 */

/** Failure codes persisted on the publication record and exposed by the API. */
const HEAD_CHANGED = "head_changed";
const SNAPSHOT_INVALID = "snapshot_invalid";
const GITHUB_ERROR = "github_error";

/** A processing failure; never carries draft content or credentials. */
class PublicationFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PublicationFailure";
  }
}

const failureCode = (error: unknown): string =>
  error instanceof Error && "code" in error
    ? String((error as { code: unknown }).code)
    : "processing_failed";

/** Writes one audit log entry for a publication (spec §17.1). */
export const writePublicationAudit = async (
  context: PublicationContext,
  publication: Publication,
  entry: {
    result: "started" | "succeeded" | "failed" | "cancelled";
    createdAt: string;
    errorCode?: string | null;
  },
): Promise<void> => {
  const intent = await getIntent(context.db, publication.intentId);
  await insertAuditLog(context.db, {
    id: context.randomUUID(),
    actorId: intent?.actorId ?? "unknown",
    action: publication.action,
    draftId: publication.draftId,
    draftRevision: publication.draftRevision,
    snapshotHash: publication.snapshotHash,
    result: entry.result,
    commitSha: publication.commitSha,
    prNumber: publication.prNumber,
    errorCode: entry.errorCode ?? null,
    createdAt: entry.createdAt,
  });
};

/**
 * The single way a stage is advanced in D1. Returns `null` when the event is
 * not valid for the current stage; the processor treats that as a bug while
 * polling treats it as a duplicate observation.
 */
export const advanceStage = async (
  context: PublicationContext,
  publication: Publication,
  event: PublicationEvent,
  patch: PublicationPatch = {},
): Promise<Publication | null> => {
  const status = advancePublicationStage(publication.status, event);
  if (!status) return null;

  await updatePublication(
    context.db,
    publication.id,
    { ...patch, status },
    context.now().toISOString(),
  );

  return { ...publication, ...patch, status };
};

const updateStage = async (
  context: PublicationContext,
  publication: Publication,
  event: PublicationEvent,
  patch: PublicationPatch = {},
): Promise<Publication> => {
  const updated = await advanceStage(context, publication, event, patch);
  if (!updated) {
    throw new InvalidPublicationTransitionError(publication.status, event);
  }

  return updated;
};

/**
 * Runs one approved attempt: start audit, process, mark failure, reload
 * (spec §8.6, §13.2). Shared by confirm and retry to keep the write order.
 */
export const runPublicationAttempt = async (
  context: PublicationContext,
  publicationId: string,
  startedAt: string,
): Promise<Publication | null> => {
  const publication = await getPublication(context.db, publicationId);
  if (!publication) return null;

  await writePublicationAudit(context, publication, {
    result: "started",
    createdAt: startedAt,
  });

  try {
    await processPublication(context, publicationId);
  } catch (error) {
    const code = failureCode(error);
    const failedAt = context.now().toISOString();

    await updatePublication(
      context.db,
      publicationId,
      { status: "failed", errorCode: code },
      failedAt,
    );
    await writePublicationAudit(context, publication, {
      result: "failed",
      errorCode: code,
      createdAt: failedAt,
    });
    log.error("Publication attempt failed", { publicationId, code });
  }

  return getPublication(context.db, publicationId);
};

const toGitHubFailure = (error: unknown): never => {
  if (error instanceof PublicationFailure) {
    throw error;
  }

  if (error instanceof GitHubError) {
    throw new PublicationFailure(GITHUB_ERROR, error.message);
  }

  throw error;
};

/** Extracts the article title from the snapshot's index.md content. */
const titleFromFiles = (files: readonly LoadedSnapshotFile[]): string => {
  for (const file of files) {
    if (!file.path.endsWith("/index.md")) continue;
    const parsed = parsePostSource(decodeUtf8(file.bytes));
    if (parsed.ok) {
      return parsed.value.frontmatter.title;
    }
  }

  return "Studio draft";
};

/**
 * Returns whether every snapshot file already matches the branch content.
 *
 * This prevents duplicate commits on retry and after a previous commit step,
 * and keeps "Commit only" idempotent.
 */
const filesAlreadyApplied = async (
  context: PublicationContext,
  branch: string,
  files: readonly LoadedSnapshotFile[],
): Promise<boolean> => {
  for (const file of files) {
    const current = await context.github.getFile(file.path, branch);
    if (current === null) return false;

    const sha = await gitBlobSha(file.bytes);
    if (current.sha !== sha) return false;
  }

  return true;
};

const ensureIndexPathGuard = (files: readonly LoadedSnapshotFile[]): void => {
  const index = files.find((file) => file.path.endsWith("/index.md"));
  if (!index) {
    throw new PublicationFailure(SNAPSHOT_INVALID, "Snapshot has no index.md.");
  }
};

/** Processes an approved publication. */
const processPublication = async (
  context: PublicationContext,
  publicationId: string,
): Promise<Publication> => {
  let publication = await getPublication(context.db, publicationId);
  if (!publication) {
    throw internalError("Publication not found.");
  }

  if (isTerminalStage(publication.status)) {
    return publication;
  }

  const intent = await getIntent(context.db, publication.intentId);
  if (!intent) {
    throw new PublicationFailure(SNAPSHOT_INVALID, "Intent not found.");
  }

  const snapshot = await loadSnapshot({
    bucket: context.bucket,
    snapshotKey: publication.snapshotKey,
    expectedHash: publication.snapshotHash,
  });

  if (
    snapshot.draftId !== publication.draftId ||
    snapshot.draftRevision !== publication.draftRevision ||
    snapshot.action !== publication.action
  ) {
    throw new PublicationFailure(
      SNAPSHOT_INVALID,
      "Snapshot does not match the publication record.",
    );
  }

  const branch = publication.branchName ?? intent.targetBranch;
  assertStudioBranch(branch, publication.draftId);

  const files = await loadSnapshotFiles({
    bucket: context.bucket,
    payload: snapshot,
  });
  ensureIndexPathGuard(files);

  const headline = commitHeadline(titleFromFiles(files));
  const pullRequestBody = buildPullRequestBody({
    draftId: publication.draftId,
    publicationId: publication.id,
    snapshotHash: publication.snapshotHash,
    action: publication.action,
  });

  try {
    // 1) Commit step.
    if (publication.commitSha === null) {
      const branchHead = await context.github.getBranchHead(branch);
      let expectedHeadOid: string;
      let alreadyApplied = false;

      if (branchHead === null) {
        if (intent.expectedHeadSha === null) {
          throw new PublicationFailure(
            HEAD_CHANGED,
            "Base head SHA is missing from the approved intent.",
          );
        }
        expectedHeadOid = intent.expectedHeadSha;
      } else {
        if (intent.expectedHeadSha !== branchHead) {
          throw new PublicationFailure(
            HEAD_CHANGED,
            "Head SHA changed after approval; the approval is invalid.",
          );
        }

        expectedHeadOid = branchHead;
        alreadyApplied = await filesAlreadyApplied(context, branch, files);
      }

      if (alreadyApplied) {
        publication = await updateStage(
          context,
          publication,
          "commit_created",
          { commitSha: expectedHeadOid, branchName: branch },
        );
      } else {
        const commit = await context.github.createCommitOnBranch({
          branch,
          expectedHeadOid,
          headline,
          body: pullRequestBody,
          additions: files.map((file) => ({
            path: file.path,
            contentsBase64: file.base64,
          })),
          deletions: [],
        });

        publication = await updateStage(
          context,
          publication,
          "commit_created",
          { commitSha: commit.headSha, branchName: branch },
        );
      }
    }

    if (publication.action === "commit") {
      await finalizeAudit(context, publication, "succeeded");
      return publication;
    }

    // 2) Pull request step.
    if (publication.prNumber === null) {
      const pullRequest = await context.github.createPullRequest({
        title: headline,
        body: pullRequestBody,
        head: branch,
        base: BASE_BRANCH,
        draft: true,
      });

      publication = await updateStage(context, publication, "pr_created", {
        prNumber: pullRequest.number,
      });
    }

    if (publication.action !== "publish") {
      await finalizeAudit(context, publication, "succeeded");
      return publication;
    }

    // 3) Publish step: mark ready, verify the approved head, enable auto merge.
    const commitSha = publication.commitSha;
    const pullRequestNumber = publication.prNumber;
    if (!commitSha || pullRequestNumber === null) {
      throw new PublicationFailure(
        HEAD_CHANGED,
        "Publication has no approved commit SHA or pull request.",
      );
    }

    const current = await context.github.getPullRequest(pullRequestNumber);
    if (current.merged) {
      publication = await updateStage(context, publication, "merged", {
        mergeCommitSha: current.mergeCommitSha,
      });
      await finalizeAudit(context, publication, "succeeded");
      return publication;
    }

    if (current.headSha !== commitSha) {
      throw new PublicationFailure(
        HEAD_CHANGED,
        "Pull request head changed after approval; refusing to enable auto-merge.",
      );
    }

    if (current.isDraft) {
      await context.github.markPullRequestReadyForReview(pullRequestNumber);
    }

    const ready = await context.github.getPullRequest(pullRequestNumber);
    if (ready.headSha !== commitSha) {
      throw new PublicationFailure(
        HEAD_CHANGED,
        "Pull request head changed after approval; refusing to enable auto-merge.",
      );
    }

    await context.github.enableAutoMerge({
      pullRequestNumber,
      expectedHeadSha: commitSha,
      mergeMethod: "SQUASH",
    });

    // Auto-merge is now enabled but required checks have not necessarily
    // finished yet (spec §14.7 step 6 before step 7).
    if (
      publication.status === "committed" ||
      publication.status === "draft_pr" ||
      publication.status === "preview_ready"
    ) {
      publication = await updateStage(
        context,
        publication,
        "publish_approved",
        { errorCode: null },
      );
    } else {
      await updatePublication(
        context.db,
        publication.id,
        { errorCode: null },
        context.now().toISOString(),
      );
      const refreshed = await getPublication(context.db, publication.id);
      if (refreshed) publication = refreshed;
    }

    await finalizeAudit(context, publication, "succeeded");
    return publication;
  } catch (error) {
    return toGitHubFailure(error);
  }
};

const finalizeAudit = async (
  context: PublicationContext,
  publication: Publication,
  result: "succeeded" | "cancelled",
): Promise<void> => {
  await writePublicationAudit(context, publication, {
    result,
    createdAt: context.now().toISOString(),
  });
};
