import { describe, expect, it } from "vitest";
import type { MarkdownSafety } from "../../../src/client/editor/markdown-guard";
import {
  createDraftSession,
  getPendingAutosave,
  hasEdits,
  reduceDraftSession,
} from "../../../src/client/features/editor/draft-session";
import {
  draftContentsEqual,
  frontmattersEqual,
  localDraftFromServer,
  localDraftFromSummary,
  type DraftContent,
  type LocalDraft,
} from "../../../src/client/storage/draft-model";
import {
  applyLocalEdit,
  applySyncConflict,
  applySyncError,
  applySyncOffline,
  applySyncSuccess,
  beginSync,
} from "../../../src/client/storage/draft-record";
import { planDraftMerge } from "../../../src/client/sync/draft-merge";
import type {
  Draft,
  DraftSummary,
  SerializedFrontmatter,
} from "../../../src/shared/contracts";

const now = "2026-12-11T00:00:00.000Z";
const later = "2026-12-11T01:00:00.000Z";

const frontmatter = (
  overrides: Partial<SerializedFrontmatter> = {},
): SerializedFrontmatter => ({
  title: "テスト記事",
  description: "説明",
  created: now,
  draft: true,
  id: "post-id",
  categories: ["tech"],
  tags: ["typescript"],
  ...overrides,
});

const content = (markdown: string): DraftContent => ({
  markdown,
  frontmatter: frontmatter(),
});

const safety = (canUseRichEditor = true): MarkdownSafety => ({
  canUseRichEditor,
  analysis: { issues: [], features: [], canUseRichEditor },
  roundTripDifferences: [],
  reason: canUseRichEditor ? null : "unsupported_syntax",
});

const serverDraft = (overrides: Partial<Draft> = {}): Draft => ({
  id: "draft-1",
  slug: "20260101-test",
  frontmatter: frontmatter(),
  markdown: "# 本文\n",
  revision: 3,
  baseCommitSha: null,
  baseBlobSha: null,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

const localRecord = (overrides: Partial<LocalDraft> = {}): LocalDraft => ({
  ...localDraftFromServer(serverDraft(), { now }),
  ...overrides,
});

const serverSummary = (
  overrides: Partial<DraftSummary> = {},
): DraftSummary => ({
  id: "draft-1",
  slug: "20260101-test",
  frontmatter: frontmatter(),
  revision: 3,
  createdAt: now,
  updatedAt: now,
  latestPublication: null,
  ...overrides,
});

describe("draft session", () => {
  it("does not schedule a write when a draft is only loaded", () => {
    const session = createDraftSession({
      draftId: "draft-1",
      content: content("# 本文\n"),
      safety: safety(),
    });

    expect(getPendingAutosave(session)).toBeNull();
    expect(hasEdits(session)).toBe(false);
    expect(session.original).toBe(session.content);
    expect(session.editCount).toBe(0);
  });

  it("starts in source mode when rich editing is unsafe", () => {
    const session = createDraftSession({
      draftId: "draft-1",
      content: content("<div>raw html</div>\n"),
      safety: safety(false),
    });

    expect(session.mode).toBe("source");
    expect(session.richBlocked).toBe(true);
  });

  it("returns the edited content for autosave and clears it once saved", () => {
    const loaded = createDraftSession({
      draftId: "draft-1",
      content: content("# 本文\n"),
      safety: safety(),
    });

    const edited = reduceDraftSession(loaded, {
      type: "edit-markdown",
      markdown: "# 本文\n\n追記\n",
    });

    expect(getPendingAutosave(edited)).toEqual({
      markdown: "# 本文\n\n追記\n",
      frontmatter: frontmatter(),
    });
    expect(hasEdits(edited)).toBe(true);

    const saved = reduceDraftSession(edited, {
      type: "mark-saved",
      content: edited.content,
    });
    expect(getPendingAutosave(saved)).toBeNull();
    expect(hasEdits(saved)).toBe(true);
  });

  it("keeps the body untouched when only the frontmatter changes", () => {
    const loaded = createDraftSession({
      draftId: "draft-1",
      content: content("# 本文\n"),
      safety: safety(),
    });

    const edited = reduceDraftSession(loaded, {
      type: "edit-frontmatter",
      frontmatter: frontmatter({ title: "新しいタイトル" }),
    });

    expect(edited.content.markdown).toBe("# 本文\n");
    expect(edited.content.frontmatter.title).toBe("新しいタイトル");
  });

  it("refuses to switch to rich mode when the guard blocks it", () => {
    const loaded = createDraftSession({
      draftId: "draft-1",
      content: content("本文\n"),
      safety: safety(),
    });

    const switched = reduceDraftSession(loaded, {
      type: "switch-mode",
      mode: "rich",
      safety: safety(false),
    });

    expect(switched.mode).toBe("source");
    expect(switched.richBlocked).toBe(true);
  });

  it("reloads content without carrying edit state over", () => {
    const loaded = createDraftSession({
      draftId: "draft-1",
      content: content("# 本文\n"),
      safety: safety(),
    });
    const edited = reduceDraftSession(loaded, {
      type: "edit-markdown",
      markdown: "# 変更\n",
    });
    const reloaded = reduceDraftSession(edited, {
      type: "reload",
      content: content("# サーバー版\n"),
      safety: safety(),
    });

    expect(reloaded.content.markdown).toBe("# サーバー版\n");
    expect(reloaded.editCount).toBe(0);
    expect(getPendingAutosave(reloaded)).toBeNull();
  });
});

describe("local draft record transitions", () => {
  it("starts clean after a server draft is stored", () => {
    const record = localRecord();
    expect(record.dirty).toBe(false);
    expect(record.syncStatus).toBe("synced");
    expect(record.serverRevision).toBe(3);
  });

  it("marks local edits dirty and saved locally", () => {
    const updated = applyLocalEdit(localRecord(), content("# 編集\n"), later);
    expect(updated.dirty).toBe(true);
    expect(updated.syncStatus).toBe("saved_locally");
    expect(updated.localRevision).toBe(1);
    expect(updated.markdown).toBe("# 編集\n");
  });

  it("marks syncing, then synced when the content did not change meanwhile", () => {
    const edited = applyLocalEdit(localRecord(), content("# 編集\n"), later);
    const syncing = beginSync(edited);
    expect(syncing.syncStatus).toBe("syncing");

    const response = serverDraft({
      revision: 4,
      markdown: "# 編集\n",
      updatedAt: later,
    });
    const synced = applySyncSuccess(
      syncing,
      response,
      content("# 編集\n"),
      later,
    );
    expect(synced.dirty).toBe(false);
    expect(synced.syncStatus).toBe("synced");
    expect(synced.serverRevision).toBe(4);
    expect(synced.lastError).toBeNull();
  });

  it("stays dirty when the user edits while a sync is in flight", () => {
    const edited = applyLocalEdit(localRecord(), content("# 編集1\n"), later);
    const response = serverDraft({
      revision: 4,
      markdown: "# 編集1\n",
      updatedAt: later,
    });
    const inFlightEdit = content("# 編集2\n");

    const synced = applySyncSuccess(
      { ...edited, markdown: inFlightEdit.markdown },
      response,
      content("# 編集1\n"),
      later,
    );

    expect(synced.dirty).toBe(true);
    expect(synced.syncStatus).toBe("saved_locally");
    expect(synced.serverRevision).toBe(4);
  });

  it("records a revision conflict without losing local content", () => {
    const edited = applyLocalEdit(
      localRecord(),
      content("# ローカル\n"),
      later,
    );
    const server = serverDraft({ revision: 9, markdown: "# サーバー\n" });
    const conflicted = applySyncConflict(edited, server);

    expect(conflicted.syncStatus).toBe("conflict");
    expect(conflicted.dirty).toBe(true);
    expect(conflicted.markdown).toBe("# ローカル\n");
    expect(conflicted.serverRevision).toBe(9);
  });

  it("keeps local changes on offline and error outcomes", () => {
    const edited = applyLocalEdit(localRecord(), content("# 編集\n"), later);

    expect(applySyncOffline(edited).syncStatus).toBe("offline");
    const failed = applySyncError(edited, "サーバーエラー");
    expect(failed.syncStatus).toBe("error");
    expect(failed.lastError).toBe("サーバーエラー");
    expect(failed.markdown).toBe("# 編集\n");
  });

  it("compares content and frontmatter without relying on object identity", () => {
    expect(draftContentsEqual(content("# 本文\n"), content("# 本文\n"))).toBe(
      true,
    );
    expect(frontmattersEqual(frontmatter(), frontmatter())).toBe(true);
    expect(
      frontmattersEqual(
        frontmatter({ tags: ["a", "b"] }),
        frontmatter({ tags: ["b", "a"] }),
      ),
    ).toBe(false);
  });
});

describe("draft list merge", () => {
  it("inserts drafts that only exist on the server", () => {
    const decisions = planDraftMerge([], [serverSummary()]);
    expect(decisions).toEqual([{ kind: "insert", summary: serverSummary() }]);
  });

  it("never overwrites a dirty local draft", () => {
    const local = applyLocalEdit(localRecord(), content("# ローカル\n"), later);
    const decisions = planDraftMerge([local], [serverSummary({ revision: 7 })]);

    expect(decisions).toEqual([
      {
        kind: "keep-local",
        summary: serverSummary({ revision: 7 }),
        reason: "dirty",
      },
    ]);
  });

  it("never overwrites a conflicting local draft", () => {
    const local = {
      ...localRecord(),
      syncStatus: "conflict" as const,
      dirty: true,
    };
    const decisions = planDraftMerge([local], [serverSummary({ revision: 7 })]);
    expect(decisions[0]).toMatchObject({
      kind: "keep-local",
      reason: "conflict",
    });
  });

  it("refreshes a clean draft when the server revision is newer", () => {
    const decisions = planDraftMerge(
      [localRecord()],
      [serverSummary({ revision: 4 })],
    );
    expect(decisions).toEqual([
      {
        kind: "refresh",
        summary: serverSummary({ revision: 4 }),
        reloadContent: true,
      },
    ]);
  });

  it("refreshes publication information without reloading the body", () => {
    const publication = {
      id: "pub-1",
      draftId: "draft-1",
      action: "create_pr" as const,
      stage: "preview_ready" as const,
      draftRevision: 3,
      branchName: "studio/branch",
      commitSha: null,
      prNumber: 12,
      previewUrl: "https://preview.example.com/",
      updatedAt: later,
    };

    const decisions = planDraftMerge(
      [localRecord()],
      [serverSummary({ latestPublication: publication })],
    );

    expect(decisions).toEqual([
      {
        kind: "refresh",
        summary: serverSummary({ latestPublication: publication }),
        reloadContent: false,
      },
    ]);
  });

  it("ignores unchanged server summaries", () => {
    expect(planDraftMerge([localRecord()], [serverSummary()])).toEqual([]);
  });

  it("keeps a locally newer draft", () => {
    const local = { ...localRecord(), serverRevision: 10, dirty: false };
    const decisions = planDraftMerge([local], [serverSummary({ revision: 3 })]);
    expect(decisions[0]).toMatchObject({
      kind: "keep-local",
      reason: "local-newer",
    });
  });

  it("builds a summary-only record without content", () => {
    const record = localDraftFromSummary(serverSummary());
    expect(record.contentLoaded).toBe(false);
    expect(record.markdown).toBe("");
    expect(record.dirty).toBe(false);
  });
});
