import { describe, expect, it } from "vitest";
import {
  ensureUniqueFilename,
  sanitizeImageFilename,
  validateImageFile,
} from "../../../src/client/features/assets/image-files";
import {
  formValuesFromFrontmatter,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
  validateFrontmatterForm,
} from "../../../src/client/features/frontmatter/frontmatter-form";
import {
  deriveRecordVisibility,
  formatCommitHeadline,
  formatRemainingDuration,
  getIntentRemainingMs,
  getPublishActionAvailability,
  hasUnpublishedChanges,
  isPreviewStale,
} from "../../../src/client/features/publishing/publication-view";
import type { LocalDraft } from "../../../src/client/storage/draft-model";
import type { SerializedFrontmatter } from "../../../src/shared/contracts";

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

describe("frontmatter form", () => {
  it("converts datetime-local values in both directions", () => {
    const local = toDateTimeLocalValue("2026-12-11T03:04:05.000Z");
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromDateTimeLocalValue(local)).toBe(new Date(local).toISOString());
  });

  it("keeps tag arrays intact in the form values", () => {
    expect(formValuesFromFrontmatter(frontmatter).tags).toEqual(["typescript"]);
  });

  it("validates a complete form", () => {
    const values = formValuesFromFrontmatter(frontmatter);
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frontmatter.title).toBe("テスト記事");
      expect(result.frontmatter.tags).toEqual(["typescript"]);
    }
  });

  it("rejects an empty title with a Japanese message", () => {
    const values = { ...formValuesFromFrontmatter(frontmatter), title: "" };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.title).toBeTruthy();
      expect(result.errors.title).toMatch(/タイトル/);
    }
  });

  it("requires at least one category", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: [],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.categories).toMatch(/カテゴリ/);
  });

  it("accepts arbitrary URL-safe categories and tags", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["papercraft"],
      tags: ["Nix", "my-tag.v2", "2026-review"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frontmatter.categories).toEqual(["papercraft"]);
      expect(result.frontmatter.tags).toEqual([
        "Nix",
        "my-tag.v2",
        "2026-review",
      ]);
    }
  });

  it("rejects category values that are not URL-safe", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["My Category"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.categories).toMatch(/使用できません/);
    }
  });

  it("rejects tag values that are not URL-safe", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      tags: ["日本語"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.tags).toMatch(/使用できません/);
  });

  it("rejects duplicate categories", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      categories: ["tech", "tech"],
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.categories).toMatch(/重複/);
  });

  it("rejects more than 50 tags", () => {
    const values = {
      ...formValuesFromFrontmatter(frontmatter),
      tags: Array.from({ length: 51 }, (_, index) => `tag-${index}`),
    };
    const result = validateFrontmatterForm(values);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.tags).toMatch(/50/);
  });
});

describe("image file helpers", () => {
  it("sanitizes unsafe file names while keeping the extension", () => {
    expect(sanitizeImageFilename("my photo (1).PNG")).toBe("my-photo-1.png");
    expect(sanitizeImageFilename("写真.png")).toBe("image.png");
    expect(sanitizeImageFilename("../../secret.png")).toBe("secret.png");
  });

  it("avoids duplicate names", () => {
    expect(ensureUniqueFilename("image.png", ["image.png"])).toBe(
      "image-1.png",
    );
    expect(
      ensureUniqueFilename("image.png", ["image.png", "image-1.png"]),
    ).toBe("image-2.png");
  });

  it("validates size and content type", () => {
    expect(
      validateImageFile({ name: "a.png", type: "image/png", size: 1024 }),
    ).toMatchObject({ ok: true, filename: "a.png" });

    expect(
      validateImageFile({ name: "a.svg", type: "image/svg+xml", size: 1024 })
        .ok,
    ).toBe(false);

    expect(
      validateImageFile({ name: "a.png", type: "image/png", size: 0 }).ok,
    ).toBe(false);
  });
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
