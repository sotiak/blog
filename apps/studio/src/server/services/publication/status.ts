import {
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
  isTerminalStage,
  type PublicationEvent,
} from "../../../shared/publication-state";
import { conflict, notFound } from "../../lib/errors";
import { log } from "../../lib/logger";
import { getDraft } from "../../repositories/drafts";
import {
  getPublication,
  listPublicationsByDraft,
  updatePublication,
  type PublicationPatch,
} from "../../repositories/publications";
import type { GitHubCheckRun, GitHubPullRequestState } from "../github/types";
import { clearPublishedPostCache } from "../posts";
import type { PublicationContext } from "./context";
import {
  advanceStage,
  runPublicationAttempt,
  writePublicationAudit,
} from "./processor";
import { loadSnapshot } from "./snapshots";

/**
 * Publication observation and recovery (spec §13.2, §14.7, §14.8, §15).
 * Polling is how Studio learns that a publication progressed; the state
 * machine stays pure and this module owns the resulting D1 writes.
 */

const maxOrNull = (values: readonly number[]): number | null =>
  values.length === 0 ? null : Math.max(...values);

const requirePublication = async (
  context: PublicationContext,
  publicationId: string,
): Promise<Publication> => {
  const publication = await getPublication(context.db, publicationId);
  if (!publication) {
    throw notFound("Publication not found.");
  }

  return publication;
};

const repositoryUrl = (context: PublicationContext): string =>
  `https://github.com/${context.repository.owner}/${context.repository.name}`;

const toCheckRun = (
  check: RefreshedPublication["checks"][number],
): CheckRun => ({
  name: check.name,
  status: check.status,
  conclusion: check.conclusion,
  detailsUrl: check.detailsUrl,
});

type RefreshedPublication = {
  publication: Publication;
  pullRequest: GitHubPullRequestState | null;
  checks: GitHubCheckRun[];
  mergeChecks: GitHubCheckRun[];
  error: string | null;
};

const isFailedConclusion = (
  conclusion: GitHubCheckRun["conclusion"],
): boolean =>
  conclusion === "failure" ||
  conclusion === "timed_out" ||
  conclusion === "cancelled" ||
  conclusion === "action_required";

const checksPassed = (checks: readonly GitHubCheckRun[]): boolean =>
  checks.length > 0 &&
  checks.every(
    (check) =>
      check.status === "completed" &&
      (check.conclusion === "success" ||
        check.conclusion === "neutral" ||
        check.conclusion === "skipped"),
  );

const checksFailed = (checks: readonly GitHubCheckRun[]): boolean =>
  checks.some(
    (check) =>
      check.status === "completed" && isFailedConclusion(check.conclusion),
  );

const findPreviewUrl = (checks: readonly GitHubCheckRun[]): string | null => {
  for (const check of checks) {
    const url = check.detailsUrl;
    if (!url) continue;
    try {
      if (new URL(url).hostname.endsWith(".workers.dev")) return url;
    } catch {
      continue;
    }
  }

  return null;
};

const deploymentCheckPattern = /(workers builds|deploy|deployment)/i;

const findDeploymentCheck = (
  checks: readonly GitHubCheckRun[],
): GitHubCheckRun | null =>
  checks.find((check) => deploymentCheckPattern.test(check.name)) ?? null;

/** Advances from a GitHub observation; a duplicate poll is a no-op. */
const transition = async (
  context: PublicationContext,
  publication: Publication,
  event: PublicationEvent,
  patch: PublicationPatch = {},
): Promise<Publication> =>
  (await advanceStage(context, publication, event, patch)) ?? publication;

const fail = (
  context: PublicationContext,
  publication: Publication,
  errorCode: string,
  deploymentId: string | null = null,
): Promise<Publication> =>
  transition(context, publication, "failed", {
    errorCode,
    ...(deploymentId ? { deploymentId } : {}),
  });

/** Refreshes a publication from GitHub, advancing its state when safe. */
const refreshPublication = async (
  context: PublicationContext,
  initial: Publication,
): Promise<RefreshedPublication> => {
  let publication = initial;

  if (isTerminalStage(publication.status)) {
    return {
      publication,
      pullRequest: null,
      checks: [],
      mergeChecks: [],
      error: null,
    };
  }

  let pullRequest: GitHubPullRequestState | null = null;
  let checks: GitHubCheckRun[] = [];
  let mergeChecks: GitHubCheckRun[] = [];
  let error: string | null = null;

  try {
    if (publication.commitSha) {
      checks = await context.github.getCheckRuns(publication.commitSha);
    }

    if (publication.prNumber !== null) {
      pullRequest = await context.github.getPullRequest(publication.prNumber);
    }

    if (publication.mergeCommitSha) {
      mergeChecks = await context.github.getCheckRuns(
        publication.mergeCommitSha,
      );
    }

    // Preview availability: Workers Builds check runs link the preview URL.
    const previewUrl =
      publication.previewUrl ?? findPreviewUrl([...checks, ...mergeChecks]);
    if (previewUrl) {
      if (publication.status === "draft_pr") {
        publication = await transition(
          context,
          publication,
          "preview_available",
          { previewUrl },
        );
      } else if (publication.previewUrl !== previewUrl) {
        await updatePublication(
          context.db,
          publication.id,
          { previewUrl },
          context.now().toISOString(),
        );
        publication = { ...publication, previewUrl };
      }
    }

    // A closed, unmerged PR is a terminal failure.
    if (
      pullRequest &&
      pullRequest.state === "closed" &&
      !pullRequest.merged &&
      publication.status !== "pending_deployment"
    ) {
      log.warn("Publication PR was closed without merging", {
        publicationId: publication.id,
      });
      publication = await fail(context, publication, "pr_closed");
    }

    // Merge observed in any in-flight stage.
    if (
      pullRequest?.merged &&
      (publication.status === "draft_pr" ||
        publication.status === "preview_ready" ||
        publication.status === "pending_checks" ||
        publication.status === "pending_merge")
    ) {
      publication = await transition(context, publication, "merged", {
        mergeCommitSha: pullRequest.mergeCommitSha,
      });
    }

    if (publication.status === "pending_checks") {
      if (checksFailed(checks)) {
        publication = await fail(context, publication, "checks_failed");
      } else if (checksPassed(checks)) {
        publication = await transition(context, publication, "checks_passed");
      }
    }

    if (publication.status === "pending_deployment") {
      const deployment = findDeploymentCheck(mergeChecks);
      if (deployment?.conclusion === "success") {
        publication = await transition(
          context,
          publication,
          "deployment_succeeded",
          { deploymentId: deployment.externalId },
        );
      } else if (deployment && isFailedConclusion(deployment.conclusion)) {
        publication = await fail(
          context,
          publication,
          "deployment_failed",
          deployment.externalId,
        );
      }
    }
  } catch (refreshError) {
    error = "GitHub の状態を取得できませんでした。";
    log.warn("Publication status refresh failed", {
      publicationId: publication.id,
      error:
        refreshError instanceof Error ? refreshError.message : "unknown error",
    });
  }

  if (
    publication.status === "pending_deployment" ||
    publication.status === "published"
  ) {
    // Content can now be read from GitHub on master; do not serve a stale
    // published-post listing.
    clearPublishedPostCache();
  }

  return { publication, pullRequest, checks, mergeChecks, error };
};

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
      : isFailedConclusion(deployment.conclusion)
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
  const initial = await requirePublication(context, publicationId);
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
  const publication = await requirePublication(context, publicationId);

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

  const updated = await runPublicationAttempt(context, publicationId, now);
  if (!updated) {
    throw notFound("Publication not found.");
  }

  return updated;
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
  const publication = await requirePublication(context, publicationId);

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
  await writePublicationAudit(context, publication, {
    result: "cancelled",
    createdAt: now,
  });

  return requirePublication(context, publicationId);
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
