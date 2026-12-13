import type { Publication } from "../../../shared/contracts";
import {
  advancePublicationStage,
  isTerminalStage,
} from "../../../shared/publication-state";
import { log } from "../../lib/logger";
import { updatePublication } from "../../repositories/publications";
import type { GitHubCheckRun, GitHubPullRequestState } from "../github/types";
import { clearPublishedPostCache } from "../posts";
import type { PublicationContext } from "./context";

/**
 * Polls GitHub for publication progress (spec §14.7, §14.8).
 *
 * The initial implementation refreshes state when Studio asks for it. Webhooks
 * or Cloudflare Workflows can replace this later without changing the state
 * machine.
 */

export type RefreshedPublication = {
  publication: Publication;
  pullRequest: GitHubPullRequestState | null;
  checks: GitHubCheckRun[];
  mergeChecks: GitHubCheckRun[];
  error: string | null;
};

const findPreviewUrl = (checks: readonly GitHubCheckRun[]): string | null => {
  for (const check of checks) {
    if (!check.detailsUrl) continue;
    try {
      const url = new URL(check.detailsUrl);
      if (url.hostname.endsWith(".workers.dev")) {
        return check.detailsUrl;
      }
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
      check.status === "completed" &&
      (check.conclusion === "failure" ||
        check.conclusion === "timed_out" ||
        check.conclusion === "cancelled" ||
        check.conclusion === "action_required"),
  );

const transition = async (
  context: PublicationContext,
  publication: Publication,
  event: Parameters<typeof advancePublicationStage>[1],
  patch: Parameters<typeof updatePublication>[2] = {},
): Promise<Publication> => {
  const next = advancePublicationStage(publication.status, event);
  if (!next) {
    // Already past this transition (for example a duplicate poll).
    return publication;
  }

  await updatePublication(
    context.db,
    publication.id,
    { ...patch, status: next },
    context.now().toISOString(),
  );

  return { ...publication, ...patch, status: next };
};

const fail = async (
  context: PublicationContext,
  publication: Publication,
  errorCode: string,
  deploymentId: string | null = null,
): Promise<Publication> => {
  await updatePublication(
    context.db,
    publication.id,
    {
      status: "failed",
      errorCode,
      ...(deploymentId ? { deploymentId } : {}),
    },
    context.now().toISOString(),
  );

  return {
    ...publication,
    status: "failed",
    errorCode,
    ...(deploymentId ? { deploymentId } : {}),
  };
};

/** Refreshes a publication from GitHub, advancing its state when safe. */
export const refreshPublication = async (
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
      } else if (
        deployment &&
        (deployment.conclusion === "failure" ||
          deployment.conclusion === "timed_out" ||
          deployment.conclusion === "cancelled" ||
          deployment.conclusion === "action_required")
      ) {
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

export { findDeploymentCheck, findPreviewUrl };
