import { describe, expect, it } from "vitest";

import type { PublicationStage } from "../../../src/shared/contracts";
import {
  deriveVisibility,
  type VisibilityInput,
} from "../../../src/shared/publication-state";

type VisibilityCase = {
  label: string;
  input: VisibilityInput;
  expected: ReturnType<typeof deriveVisibility>;
};

const baseInput: VisibilityInput = {
  latestStage: null,
  draftRevision: 1,
  previewRevision: null,
  publishedRevision: null,
};

const CASES: readonly VisibilityCase[] = [
  {
    label: "never-published draft",
    input: { ...baseInput, latestStage: null },
    expected: "private",
  },
  {
    label: "private stage",
    input: { ...baseInput, latestStage: "private" },
    expected: "private",
  },
  {
    label: "committed revision without preview",
    input: {
      ...baseInput,
      latestStage: "committed",
      draftRevision: 2,
    },
    expected: "committed",
  },
  {
    label: "draft PR without preview",
    input: { ...baseInput, latestStage: "draft_pr", draftRevision: 2 },
    expected: "draft_pr",
  },
  {
    label: "draft PR with an available preview",
    input: {
      ...baseInput,
      latestStage: "draft_pr",
      draftRevision: 2,
      previewRevision: 2,
    },
    expected: "preview_available",
  },
  {
    label: "preview ready stage",
    input: { ...baseInput, latestStage: "preview_ready", draftRevision: 2 },
    expected: "preview_available",
  },
  {
    label: "stale preview after a new draft revision",
    input: {
      ...baseInput,
      latestStage: "committed",
      draftRevision: 3,
      previewRevision: 2,
    },
    expected: "committed",
  },
  {
    label: "pending checks",
    input: { ...baseInput, latestStage: "pending_checks", draftRevision: 2 },
    expected: "publishing",
  },
  {
    label: "pending merge",
    input: { ...baseInput, latestStage: "pending_merge", draftRevision: 2 },
    expected: "publishing",
  },
  {
    label: "pending deployment",
    input: {
      ...baseInput,
      latestStage: "pending_deployment",
      draftRevision: 2,
    },
    expected: "publishing",
  },
  {
    label: "fully published",
    input: {
      ...baseInput,
      latestStage: "published",
      draftRevision: 2,
      publishedRevision: 2,
    },
    expected: "published",
  },
  {
    label: "published revision ahead of the draft",
    input: {
      ...baseInput,
      latestStage: "published",
      draftRevision: 2,
      publishedRevision: 3,
    },
    expected: "published",
  },
  {
    label: "unpublished changes on top of the published revision",
    input: {
      ...baseInput,
      latestStage: "committed",
      draftRevision: 3,
      publishedRevision: 2,
    },
    expected: "unpublished_changes",
  },
  {
    label: "in-flight publication of newer changes",
    input: {
      ...baseInput,
      latestStage: "pending_checks",
      draftRevision: 3,
      previewRevision: 3,
      publishedRevision: 2,
    },
    expected: "unpublished_changes",
  },
  {
    // Documented current behavior (spec §15.2 relies on the revision fields;
    // stage-only failures fall back to private rather than guessing at GitHub
    // state). Reported to the Lead instead of editing shared code.
    label: "failed publication with an existing commit",
    input: {
      ...baseInput,
      latestStage: "failed",
      draftRevision: 5,
      previewRevision: 4,
    },
    expected: "private",
  },
  {
    label: "cancelled publication with an existing commit",
    input: {
      ...baseInput,
      latestStage: "cancelled",
      draftRevision: 5,
      previewRevision: 4,
    },
    expected: "private",
  },
  {
    label: "stage missing but a preview revision exists",
    input: {
      ...baseInput,
      latestStage: null,
      draftRevision: 2,
      previewRevision: 2,
    },
    expected: "private",
  },
];

describe("deriveVisibility", () => {
  it.each(CASES)("$label -> $expected", ({ input, expected }) => {
    expect(deriveVisibility(input)).toBe(expected);
  });

  it("prefers the published revision over an older in-flight stage", () => {
    expect(
      deriveVisibility({
        latestStage: "pending_deployment",
        draftRevision: 2,
        previewRevision: 2,
        publishedRevision: 2,
      }),
    ).toBe("published");
  });

  it("treats a preview at or above the draft revision as available", () => {
    const stages: readonly PublicationStage[] = ["committed", "draft_pr"];
    for (const latestStage of stages) {
      expect(
        deriveVisibility({
          latestStage,
          draftRevision: 4,
          previewRevision: 5,
          publishedRevision: null,
        }),
      ).toBe("preview_available");
    }
  });
});
