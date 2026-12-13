import {
  BASE_BRANCH,
  type CheckRun,
  type Publication,
  type PublicationStage,
  type PublicationStatusResponse,
  type PublicationTracking,
  type RevisionTracking,
  type VisibilityStatus,
} from "../../../shared/contracts";
import {
  canCancelStage,
  canRetryStage,
  deriveVisibility,
} from "../../../shared/publication-state";
import { conflict, notFound } from "../../lib/errors";
import { log } from "../../lib/logger";
import { insertAuditLog } from "../../repositories/audit-log";
import { getDraft } from "../../repositories/drafts";
import {
  getPublication,
  listPublicationsByDraft,
  updatePublication,
} from "../../repositories/publications";
import type { PublicationContext } from "./context";
import { processPublication } from "./processor";
import { loadSnapshot } from "./snapshots";
import {
  findDeploymentCheck,
  refreshPublication,
  type RefreshedPublication,
} from "./tracking";

/**
 * Publication query and recovery operations (spec §13.2, §14.8, §15).
 */

const maxOrNull = (values: readonly number[]): number | null =>
  values.length === 0 ? null : Math.max(...values);

const toCheckRun = (
  check: RefreshedPublication["checks"][number],
): CheckRun => ({
  name: check.name,
  status: check.status,
  conclusion: check.conclusion,
  detailsUrl: check.detailsUrl,
});

const repositoryUrl = (context: PublicationContext): string =>
  `https://github.com/${context.repository.owner}/${context.repository.name}`;

const buildTracking = (
  context: PublicationContext,
  publication: Publication,
  refreshed: RefreshedPublication,
): PublicationTracking => {
  const pullRequest = refreshed.pullRequest;
  const mergeState: PublicationTracking["mergeState"] = pullRequest
    ? pullRequest.merged
      ? "merged"
      : pullRequest.state === "closed"
        ? "closed"
        : pullRequest.autoMergeEnabled
          ? "auto_merge_enabled"
          : "open"
    : publication.mergeCommitSha
      ? "merged"
      : "unknown";

  const deployment = findDeploymentCheck(refreshed.mergeChecks);
  const deploymentStatus: PublicationTracking["deploymentStatus"] = deployment
    ? deployment.conclusion === "success"
      ? "success"
      : deployment.conclusion === "failure" ||
          deployment.conclusion === "cancelled" ||
          deployment.conclusion === "timed_out" ||
          deployment.conclusion === "action_required"
        ? "failure"
        : "pending"
    : publication.status === "published"
      ? "success"
      : "unknown";

  return {
    commitUrl: publication.commitSha
      ? `${repositoryUrl(context)}/commit/${publication.commitSha}`
      : null,
    prUrl:
      publication.prNumber !== null
        ? `${repositoryUrl(context)}/pull/${publication.prNumber}`
        : null,
    previewUrl: publication.previewUrl,
    checks: refreshed.checks.map(toCheckRun),
    mergeState,
    mergeCommitSha:
      publication.mergeCommitSha ?? pullRequest?.mergeCommitSha ?? null,
    deploymentStatus,
    deploymentId: publication.deploymentId ?? deployment?.externalId ?? null,
    error: refreshed.error ?? publication.errorCode,
  };
};

/** Loads a publication status with fresh GitHub tracking information. */
export const getPublicationStatus = async (
  context: PublicationContext,
  publicationId: string,
): Promise<PublicationStatusResponse> => {
  const initial = await getPublication(context.db, publicationId);
  if (!initial) {
    throw notFound("Publication not found.");
  }

  const refreshed = await refreshPublication(context, initial);
  const publication = refreshed.publication;

  const draft = await getDraft(context.db, publication.draftId);
  const publications = await listPublicationsByDraft(
    context.db,
    publication.draftId,
  );

  const committedRevision = maxOrNull(
    publications
      .filter((item) => item.commitSha !== null)
      .map((item) => item.draftRevision),
  );
  const previewRevision = maxOrNull(
    publications
      .filter((item) => item.previewUrl !== null)
      .map((item) => item.draftRevision),
  );
  const publishedRevision = maxOrNull(
    publications
      .filter((item) => item.status === "published")
      .map((item) => item.draftRevision),
  );

  const revisions: RevisionTracking = {
    latestDraftRevision: draft?.revision ?? publication.draftRevision,
    syncedRevision: draft?.revision ?? publication.draftRevision,
    committedRevision,
    previewRevision,
    publishedRevision,
  };

  // Cancelled/failed publications are not the visible "latest state" unless
  // nothing else exists; an earlier commit still counts as GitHub-published.
  const visibilityStage: PublicationStage | null =
    publications.find(
      (item) => item.status !== "failed" && item.status !== "cancelled",
    )?.status ??
    publications[0]?.status ??
    null;

  const visibility: VisibilityStatus = deriveVisibility({
    latestStage: visibilityStage,
    draftRevision: revisions.latestDraftRevision,
    previewRevision,
    publishedRevision,
  });

  return {
    publication,
    tracking: buildTracking(context, publication, refreshed),
    revisions,
    visibility,
  };
};

/** Retries a failed publication using its existing approved snapshot. */
export const retryPublication = async (
  context: PublicationContext,
  publicationId: string,
): Promise<Publication> => {
  const publication = await getPublication(context.db, publicationId);
  if (!publication) {
    throw notFound("Publication not found.");
  }

  if (!canRetryStage(publication.status)) {
    throw conflict("失敗した公開処理のみ再試行できます。");
  }

  if (publication.mergeCommitSha) {
    throw conflict("マージ済みの公開処理は再試行できません。");
  }

  // Re-verify the approved snapshot; retries are limited to the same snapshot
  // (spec §8.6).
  await loadSnapshot({
    bucket: context.bucket,
    snapshotKey: publication.snapshotKey,
    expectedHash: publication.snapshotHash,
  });

  const resumeStage: PublicationStage =
    publication.prNumber !== null
      ? "draft_pr"
      : publication.commitSha !== null
        ? "committed"
        : "private";

  const now = context.now().toISOString();
  await updatePublication(
    context.db,
    publicationId,
    { status: resumeStage, errorCode: null },
    now,
  );

  await insertAuditLog(context.db, {
    id: context.randomUUID(),
    actorId: (await getIntentActor(context, publication)) ?? "unknown",
    action: publication.action,
    draftId: publication.draftId,
    draftRevision: publication.draftRevision,
    snapshotHash: publication.snapshotHash,
    result: "started",
    commitSha: publication.commitSha,
    prNumber: publication.prNumber,
    errorCode: null,
    createdAt: now,
  });

  try {
    await processPublication(context, publicationId);
  } catch (error) {
    const code =
      error instanceof Error && "code" in error
        ? String((error as { code: unknown }).code)
        : "processing_failed";

    await updatePublication(
      context.db,
      publicationId,
      { status: "failed", errorCode: code },
      context.now().toISOString(),
    );

    log.error("Publication retry failed", {
      publicationId,
      code,
    });
  }

  const updated = await getPublication(context.db, publicationId);
  if (!updated) {
    throw notFound("Publication not found.");
  }

  return updated;
};

const getIntentActor = async (
  context: PublicationContext,
  publication: Publication,
): Promise<string | null> => {
  const intent = await context.db
    .prepare("SELECT actor_id FROM publication_intents WHERE id = ?1")
    .bind(publication.intentId)
    .first<{ actor_id: string }>();

  return intent?.actor_id ?? null;
};

/**
 * Requests cancellation of a pre-merge publication.
 *
 * Auto-merge is disabled first, then the PR is re-read to ensure the merge did
 * not win the race. Already merged information is never claimed to be private
 * again (spec §13.2).
 */
export const cancelPublication = async (
  context: PublicationContext,
  publicationId: string,
): Promise<Publication> => {
  const publication = await getPublication(context.db, publicationId);
  if (!publication) {
    throw notFound("Publication not found.");
  }

  if (publication.mergeCommitSha || publication.status === "published") {
    throw conflict("マージ済みの公開処理は取り消せません。");
  }

  if (!canCancelStage(publication.status)) {
    throw conflict("この公開処理は取り消せません。");
  }

  if (publication.prNumber !== null) {
    try {
      const pullRequest = await context.github.getPullRequest(
        publication.prNumber,
      );

      if (pullRequest.merged) {
        throw conflict("既にマージされています。取り消せません。");
      }

      if (pullRequest.autoMergeEnabled) {
        await context.github.disableAutoMerge(publication.prNumber);
        const after = await context.github.getPullRequest(publication.prNumber);
        if (after.merged) {
          throw conflict("マージとの競合を解消できませんでした。");
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AppError") {
        throw error;
      }

      log.warn("Auto-merge could not be disabled during cancellation", {
        publicationId,
      });
      throw conflict("Auto Merge の無効化に失敗しました。再度お試しください。");
    }
  }

  const now = context.now().toISOString();
  await updatePublication(
    context.db,
    publicationId,
    { status: "cancelled", errorCode: null },
    now,
  );

  await insertAuditLog(context.db, {
    id: context.randomUUID(),
    actorId: (await getIntentActor(context, publication)) ?? "unknown",
    action: publication.action,
    draftId: publication.draftId,
    draftRevision: publication.draftRevision,
    snapshotHash: publication.snapshotHash,
    result: "cancelled",
    commitSha: publication.commitSha,
    prNumber: publication.prNumber,
    errorCode: null,
    createdAt: now,
  });

  const updated = await getPublication(context.db, publicationId);
  if (!updated) {
    throw notFound("Publication not found.");
  }

  return updated;
};

/** Lists publications for a draft. */
export const listPublications = async (
  context: PublicationContext,
  draftId: string,
): Promise<Publication[]> => {
  const draft = await getDraft(context.db, draftId);
  if (!draft) {
    throw notFound("Draft not found.");
  }

  return listPublicationsByDraft(context.db, draftId);
};

export { BASE_BRANCH };
