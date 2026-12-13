import type {
  PublicationAction,
  PublicationStage,
  VisibilityStatus,
} from "./contracts";

/**
 * Publication state machine.
 *
 * The machine is intentionally pure: D1 records and GitHub responses are
 * interpreted by the server, then compared against these transitions. Tests
 * cover every transition, including the guard that auto-merge can only be
 * enabled by an approved publish operation.
 */

/** Events that advance a publication record. */
export const PUBLICATION_EVENTS = [
  "commit_created",
  "pr_created",
  "preview_available",
  "publish_approved",
  "checks_passed",
  "merge_enabled",
  "merged",
  "deployment_succeeded",
  "failed",
  "cancelled",
] as const;

export type PublicationEvent = (typeof PUBLICATION_EVENTS)[number];

const transitions: Readonly<
  Record<PublicationStage, Partial<Record<PublicationEvent, PublicationStage>>>
> = {
  private: {
    commit_created: "committed",
    failed: "failed",
    cancelled: "cancelled",
  },
  committed: {
    pr_created: "draft_pr",
    publish_approved: "pending_checks",
    failed: "failed",
    cancelled: "cancelled",
  },
  draft_pr: {
    preview_available: "preview_ready",
    publish_approved: "pending_checks",
    failed: "failed",
    cancelled: "cancelled",
  },
  preview_ready: {
    publish_approved: "pending_checks",
    failed: "failed",
    cancelled: "cancelled",
  },
  pending_checks: {
    checks_passed: "pending_merge",
    merge_enabled: "pending_merge",
    failed: "failed",
    cancelled: "cancelled",
  },
  pending_merge: {
    merged: "pending_deployment",
    failed: "failed",
    cancelled: "cancelled",
  },
  pending_deployment: {
    deployment_succeeded: "published",
    failed: "failed",
    cancelled: "cancelled",
  },
  published: {},
  failed: {
    cancelled: "cancelled",
  },
  cancelled: {},
};

/** Terminal stages. */
export const TERMINAL_STAGES: readonly PublicationStage[] = [
  "published",
  "failed",
  "cancelled",
];

/** Returns whether a stage is terminal. */
export const isTerminalStage = (stage: PublicationStage): boolean =>
  TERMINAL_STAGES.includes(stage);

/**
 * Computes the next stage for an event.
 *
 * Returns `null` when the transition is not allowed. Callers must treat a
 * `null` result as an invalid state transition instead of guessing.
 */
export const advancePublicationStage = (
  stage: PublicationStage,
  event: PublicationEvent,
): PublicationStage | null => transitions[stage][event] ?? null;

/**
 * Stage a publication record should have after a successful operation.
 *
 * `commit` finishes at `committed`; `create_pr` / `update_pr` finish once a
 * preview is available; `publish` continues until auto-merge is enabled.
 */
export const targetStageForAction = (
  action: PublicationAction,
): PublicationStage => {
  switch (action) {
    case "commit":
      return "committed";
    case "create_pr":
    case "update_pr":
      return "preview_ready";
    case "publish":
      return "pending_checks";
  }
};

/** Whether an operation may include a commit step. */
export const actionIncludesCommit = (action: PublicationAction): boolean => {
  void action;
  return true;
};

/** Whether an operation may create or update a pull request. */
export const actionIncludesPullRequest = (action: PublicationAction): boolean =>
  action !== "commit";

/** Whether an operation may enable auto-merge. */
export const actionEnablesAutoMerge = (action: PublicationAction): boolean =>
  action === "publish";

/**
 * Whether the user can cancel a publication.
 *
 * Cancellation is limited to pre-merge operations (spec §13.2). A merged
 * commit cannot be un-published.
 */
export const canCancelStage = (stage: PublicationStage): boolean =>
  stage === "failed" ||
  stage === "committed" ||
  stage === "draft_pr" ||
  stage === "preview_ready" ||
  stage === "pending_checks" ||
  stage === "pending_merge";

/** Whether a failed publication may be retried from its approved snapshot. */
export const canRetryStage = (stage: PublicationStage): boolean =>
  stage === "failed";

/** Publication stages that indicate work currently in progress. */
const inFlightStages: readonly PublicationStage[] = [
  "pending_checks",
  "pending_merge",
  "pending_deployment",
];

/** Returns whether a stage means the publication is still being processed. */
export const isInFlightStage = (stage: PublicationStage): boolean =>
  inFlightStages.includes(stage);

/** Input for deriving the user-facing visibility status. */
export type VisibilityInput = {
  latestStage: PublicationStage | null;
  draftRevision: number;
  /** Revision that has a preview build, when known. */
  previewRevision: number | null;
  /** Revision that is live in production, when known. */
  publishedRevision: number | null;
};

/**
 * Derives the visibility status shown in Studio (spec §15.2).
 *
 * A draft PR is not "private": the commit exists in the public repository.
 * Unpublished changes are reported separately from the last published state.
 */
export const deriveVisibility = (input: VisibilityInput): VisibilityStatus => {
  const { latestStage, draftRevision, previewRevision, publishedRevision } =
    input;

  if (publishedRevision !== null) {
    if (publishedRevision >= draftRevision) {
      return "published";
    }

    return "unpublished_changes";
  }

  if (!latestStage || latestStage === "private") {
    return "private";
  }

  if (latestStage === "failed" || latestStage === "cancelled") {
    // A failed/cancelled publication may still have created a commit or PR.
    return "private";
  }

  if (isInFlightStage(latestStage)) {
    return "publishing";
  }

  if (
    latestStage === "preview_ready" ||
    (previewRevision !== null && previewRevision >= draftRevision)
  ) {
    return "preview_available";
  }

  if (latestStage === "draft_pr") {
    return "draft_pr";
  }

  if (latestStage === "committed") {
    return "committed";
  }

  return "private";
};

/** Errors raised for disallowed transitions. */
export class InvalidPublicationTransitionError extends Error {
  readonly stage: PublicationStage;
  readonly event: PublicationEvent;

  constructor(stage: PublicationStage, event: PublicationEvent) {
    super(`Cannot apply "${event}" to publication in stage "${stage}".`);
    this.name = "InvalidPublicationTransitionError";
    this.stage = stage;
    this.event = event;
  }
}

/**
 * Applies an event, throwing for invalid transitions.
 *
 * The server uses this when advancing a publication, so an unexpected GitHub
 * observation cannot silently skip approval or checks.
 */
export const applyPublicationEvent = (
  stage: PublicationStage,
  event: PublicationEvent,
): PublicationStage => {
  const next = advancePublicationStage(stage, event);
  if (!next) {
    throw new InvalidPublicationTransitionError(stage, event);
  }

  return next;
};
