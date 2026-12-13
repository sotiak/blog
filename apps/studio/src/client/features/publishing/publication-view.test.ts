import { describe, expect, it } from "vitest";
import type { SerializedFrontmatter } from "../../../shared/contracts";
import type { LocalDraft } from "../../storage/draft-model";
import {
  deriveRecordVisibility,
  formatCommitHeadline,
  formatRemainingDuration,
  getIntentRemainingMs,
  getPublishActionAvailability,
  hasUnpublishedChanges,
  isPreviewStale,
} from "./publication-view";

const frontmatter: SerializedFrontmatter = {
  title: "テスト記事",
  description: "説明",
  created: "2026-12-11T00:00:00.000Z",
  draft: true,
  id: "post-id",
  categories: ["tech"],
  tags: ["typescript"],
};

const record = (overrides: Partial<LocalDraft> = {}): LocalDraft => ({
  id: "draft-1",
  slug: "20260101-test",
  frontmatter,
  markdown: "# 本文\n",
  serverRevision: 2,
  localRevision: 0,
  dirty: false,
  syncStatus: "synced",
  lastSyncedAt: null,
  lastError: null,
  baseCommitSha: null,
  baseBlobSha: null,
  createdAt: "2026-12-11T00:00:00.000Z",
  updatedAt: "2026-12-11T00:00:00.000Z",
  contentLoaded: true,
  latestPublication: null,
  previewRevision: null,
  publishedRevision: null,
  committedRevision: null,
  ...overrides,
});

describe("publication view model", () => {
  it("reports unpublished changes when the draft is newer than production", () => {
    const draft = record({
      serverRevision: 5,
      publishedRevision: 4,
      latestPublication: {
        id: "pub-1",
        draftId: "draft-1",
        action: "publish",
        stage: "published",
        draftRevision: 4,
        branchName: "studio/branch",
        commitSha: "a".repeat(40),
        prNumber: 3,
        previewUrl: null,
        updatedAt: "2026-12-11T00:00:00.000Z",
      },
    });

    expect(deriveRecordVisibility(draft)).toBe("unpublished_changes");
    expect(hasUnpublishedChanges(draft)).toBe(true);
  });

  it("detects stale previews", () => {
    const draft = record({
      serverRevision: 6,
      previewRevision: 5,
      latestPublication: {
        id: "pub-1",
        draftId: "draft-1",
        action: "create_pr",
        stage: "preview_ready",
        draftRevision: 5,
        branchName: "studio/branch",
        commitSha: null,
        prNumber: 3,
        previewUrl: "https://preview.example.com/",
        updatedAt: "2026-12-11T00:00:00.000Z",
      },
    });

    expect(isPreviewStale(draft)).toBe(true);
  });

  it("offers Update PR only when a PR exists", () => {
    const withoutPr = getPublishActionAvailability(record());
    expect(
      withoutPr.find((entry) => entry.action === "update_pr")?.disabled,
    ).toBe(true);
    expect(
      withoutPr.find((entry) => entry.action === "create_pr")?.disabled,
    ).toBe(false);

    const withPr = getPublishActionAvailability(
      record({
        latestPublication: {
          id: "pub-1",
          draftId: "draft-1",
          action: "create_pr",
          stage: "preview_ready",
          draftRevision: 2,
          branchName: "studio/branch",
          commitSha: null,
          prNumber: 7,
          previewUrl: null,
          updatedAt: "2026-12-11T00:00:00.000Z",
        },
      }),
    );

    expect(withPr.find((entry) => entry.action === "update_pr")?.disabled).toBe(
      false,
    );
    expect(withPr.find((entry) => entry.action === "create_pr")?.disabled).toBe(
      true,
    );
  });

  it("mirrors the server commit headline", () => {
    expect(formatCommitHeadline("短いタイトル")).toBe("content: 短いタイトル");
    const long = "あ".repeat(80);
    expect(formatCommitHeadline(long)).toBe(`content: ${"あ".repeat(60)}…`);
  });

  it("formats the intent expiry countdown", () => {
    const expiresAt = "2026-12-11T00:15:00.000Z";
    const now = Date.parse("2026-12-11T00:00:00.000Z");
    const remaining = getIntentRemainingMs(expiresAt, now);
    expect(remaining).toBe(15 * 60 * 1000);
    expect(formatRemainingDuration(remaining)).toBe("残り 15:00");
    expect(formatRemainingDuration(0)).toBe("期限切れ");
  });
});
