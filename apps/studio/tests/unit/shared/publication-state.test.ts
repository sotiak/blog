import { describe, expect, it } from "vitest";

import {
  PUBLICATION_ACTIONS,
  PUBLICATION_STAGES,
  type PublicationStage,
} from "../../../src/shared/contracts";
import {
  InvalidPublicationTransitionError,
  PUBLICATION_EVENTS,
  actionEnablesAutoMerge,
  actionIncludesCommit,
  actionIncludesPullRequest,
  advancePublicationStage,
  applyPublicationEvent,
  canCancelStage,
  canRetryStage,
  isInFlightStage,
  isTerminalStage,
  targetStageForAction,
  type PublicationEvent,
} from "../../../src/shared/publication-state";

/** Every transition the state machine allows, mirroring the spec table. */
const ALLOWED_TRANSITIONS: ReadonlyArray<
  readonly [PublicationStage, PublicationEvent, PublicationStage]
> = [
  ["private", "commit_created", "committed"],
  ["private", "failed", "failed"],
  ["private", "cancelled", "cancelled"],
  ["committed", "pr_created", "draft_pr"],
  ["committed", "publish_approved", "pending_checks"],
  ["committed", "failed", "failed"],
  ["committed", "cancelled", "cancelled"],
  ["draft_pr", "preview_available", "preview_ready"],
  ["draft_pr", "publish_approved", "pending_checks"],
  ["draft_pr", "failed", "failed"],
  ["draft_pr", "cancelled", "cancelled"],
  ["preview_ready", "publish_approved", "pending_checks"],
  ["preview_ready", "failed", "failed"],
  ["preview_ready", "cancelled", "cancelled"],
  ["pending_checks", "checks_passed", "pending_merge"],
  ["pending_checks", "merge_enabled", "pending_merge"],
  ["pending_checks", "failed", "failed"],
  ["pending_checks", "cancelled", "cancelled"],
  ["pending_merge", "merged", "pending_deployment"],
  ["pending_merge", "failed", "failed"],
  ["pending_merge", "cancelled", "cancelled"],
  ["pending_deployment", "deployment_succeeded", "published"],
  ["pending_deployment", "failed", "failed"],
  ["pending_deployment", "cancelled", "cancelled"],
  ["failed", "cancelled", "cancelled"],
];

const allowedKeys = new Set(
  ALLOWED_TRANSITIONS.map(([stage, event]) => `${stage}:${event}`),
);

const INVALID_TRANSITIONS: ReadonlyArray<
  readonly [PublicationStage, PublicationEvent]
> = PUBLICATION_STAGES.flatMap((stage) =>
  PUBLICATION_EVENTS.filter(
    (event) => !allowedKeys.has(`${stage}:${event}`),
  ).map((event) => [stage, event] as const),
);

describe("state machine transitions", () => {
  it("documents the exact publication events", () => {
    expect(PUBLICATION_EVENTS).toEqual([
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
    ]);
  });

  it.each(ALLOWED_TRANSITIONS)(
    "advances %s via %s to %s",
    (stage, event, expected) => {
      expect(advancePublicationStage(stage, event)).toBe(expected);
      expect(applyPublicationEvent(stage, event)).toBe(expected);
    },
  );

  it.each(INVALID_TRANSITIONS)("rejects %s via %s", (stage, event) => {
    expect(advancePublicationStage(stage, event)).toBeNull();
    expect(() => applyPublicationEvent(stage, event)).toThrow(
      InvalidPublicationTransitionError,
    );
  });

  it("cannot skip approval by jumping straight to merged", () => {
    expect(advancePublicationStage("draft_pr", "merged")).toBeNull();
    expect(advancePublicationStage("private", "publish_approved")).toBeNull();
  });

  it("has no transitions out of terminal stages", () => {
    expect(advancePublicationStage("published", "failed")).toBeNull();
    expect(advancePublicationStage("published", "cancelled")).toBeNull();
    expect(advancePublicationStage("cancelled", "commit_created")).toBeNull();
  });

  it("describes the invalid transition in the error", () => {
    try {
      applyPublicationEvent("published", "failed");
      throw new Error("Expected applyPublicationEvent to throw.");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidPublicationTransitionError);
      if (!(error instanceof InvalidPublicationTransitionError)) {
        throw error;
      }
      expect(error.name).toBe("InvalidPublicationTransitionError");
      expect(error.stage).toBe("published");
      expect(error.event).toBe("failed");
      expect(error.message).toContain('"failed"');
      expect(error.message).toContain('"published"');
    }
  });
});

describe("action capabilities", () => {
  it.each([
    ["commit", "committed"],
    ["create_pr", "preview_ready"],
    ["update_pr", "preview_ready"],
    ["publish", "pending_checks"],
  ] as const)("targets %s at %s", (action, expected) => {
    expect(targetStageForAction(action)).toBe(expected);
  });

  it("enables auto-merge only for publish", () => {
    for (const action of PUBLICATION_ACTIONS) {
      expect(actionEnablesAutoMerge(action)).toBe(action === "publish");
    }
  });

  it("includes a commit for every action", () => {
    for (const action of PUBLICATION_ACTIONS) {
      expect(actionIncludesCommit(action)).toBe(true);
    }
  });

  it("includes a pull request for every action except commit", () => {
    for (const action of PUBLICATION_ACTIONS) {
      expect(actionIncludesPullRequest(action)).toBe(action !== "commit");
    }
  });
});

describe("stage predicates", () => {
  const cancelable: readonly PublicationStage[] = [
    "failed",
    "committed",
    "draft_pr",
    "preview_ready",
    "pending_checks",
    "pending_merge",
  ];

  it.each(PUBLICATION_STAGES)(
    "reports canCancelStage(%s) correctly",
    (stage) => {
      expect(canCancelStage(stage)).toBe(cancelable.includes(stage));
    },
  );

  it("only retries failed publications", () => {
    for (const stage of PUBLICATION_STAGES) {
      expect(canRetryStage(stage)).toBe(stage === "failed");
    }
  });

  it.each([
    ["published", true],
    ["failed", true],
    ["cancelled", true],
    ["private", false],
    ["committed", false],
    ["draft_pr", false],
    ["preview_ready", false],
    ["pending_checks", false],
    ["pending_merge", false],
    ["pending_deployment", false],
  ] as const)("reports isTerminalStage(%s) as %s", (stage, expected) => {
    expect(isTerminalStage(stage)).toBe(expected);
  });

  it.each([
    ["pending_checks", true],
    ["pending_merge", true],
    ["pending_deployment", true],
    ["preview_ready", false],
    ["published", false],
  ] as const)("reports isInFlightStage(%s) as %s", (stage, expected) => {
    expect(isInFlightStage(stage)).toBe(expected);
  });
});
