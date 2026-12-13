import type {
  Draft,
  DraftSummary,
  PublicationSummary,
  SerializedFrontmatter,
  SyncStatus,
} from "../../shared/contracts";

/**
 * Local draft model stored in IndexedDB.
 *
 * Markdown stays the source of truth; Tiptap JSON is never persisted. A local
 * record tracks two independent kinds of state: the sync state to D1 and the
 * latest known publication state on GitHub (spec §15.1, ADR 0017).
 */

/** Editable draft content. */
export type DraftContent = {
  markdown: string;
  frontmatter: SerializedFrontmatter;
};

/** Local draft record. */
export type LocalDraft = {
  id: string;
  slug: string;
  frontmatter: SerializedFrontmatter;
  markdown: string;
  /** Revision last confirmed by the D1 API. */
  serverRevision: number;
  /** Monotonic counter of local edits; independent from `serverRevision`. */
  localRevision: number;
  /** True while the local content differs from the synced revision. */
  dirty: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  baseCommitSha: string | null;
  baseBlobSha: string | null;
  createdAt: string;
  updatedAt: string;
  /** False when only the summary has been loaded; the body is fetched on open. */
  contentLoaded: boolean;
  latestPublication: PublicationSummary | null;
  /** Revision that produced the latest preview, when known. */
  previewRevision: number | null;
  /** Revision live in production, when known. */
  publishedRevision: number | null;
  /** Revision present in the GitHub branch, when known. */
  committedRevision: number | null;
};

/** Sync state of a locally stored image. */
export type LocalAssetSyncStatus =
  "pending" | "uploading" | "uploaded" | "error";

/** Image stored locally before/after upload to the private bucket. */
export type LocalAsset = {
  /** Auto-incremented local key. */
  id?: number;
  draftId: string;
  filename: string;
  contentType: string;
  size: number;
  blob: Blob;
  syncStatus: LocalAssetSyncStatus;
  /** False when only the server-side asset metadata is known (no local bytes). */
  hasLocalBytes: boolean;
  remoteAssetId: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Unresolved revision conflict kept until the user resolves it manually. */
export type ConflictRecord = {
  draftId: string;
  localMarkdown: string;
  localFrontmatter: SerializedFrontmatter;
  localRevision: number;
  server: Draft;
  detectedAt: string;
};

/** Small key/value store for local UI preferences. */
export type MetaRecord = {
  key: string;
  value: string;
};

/** Returns the editable content of a server draft. */
export const contentFromDraft = (draft: Draft): DraftContent => ({
  markdown: draft.markdown,
  frontmatter: draft.frontmatter,
});

/** Returns the editable content of a local draft. */
export const contentFromLocalDraft = (record: LocalDraft): DraftContent => ({
  markdown: record.markdown,
  frontmatter: record.frontmatter,
});

/** Field-by-field frontmatter comparison (stable regardless of key order). */
export const frontmattersEqual = (
  left: SerializedFrontmatter,
  right: SerializedFrontmatter,
): boolean =>
  left.title === right.title &&
  left.description === right.description &&
  left.created === right.created &&
  left.draft === right.draft &&
  left.id === right.id &&
  left.categories.length === right.categories.length &&
  left.categories.every(
    (category, index) => category === right.categories[index],
  ) &&
  left.tags.length === right.tags.length &&
  left.tags.every((tag, index) => tag === right.tags[index]);

/** Compares two editable contents. */
export const draftContentsEqual = (
  left: DraftContent,
  right: DraftContent,
): boolean =>
  left.markdown === right.markdown &&
  frontmattersEqual(left.frontmatter, right.frontmatter);

/** Builds the local record for a server draft. */
export const localDraftFromServer = (
  draft: Draft,
  options: { now?: string } = {},
): LocalDraft => ({
  id: draft.id,
  slug: draft.slug,
  frontmatter: draft.frontmatter,
  markdown: draft.markdown,
  serverRevision: draft.revision,
  localRevision: 0,
  dirty: false,
  syncStatus: "synced",
  lastSyncedAt: options.now ?? new Date().toISOString(),
  lastError: null,
  baseCommitSha: draft.baseCommitSha,
  baseBlobSha: draft.baseBlobSha,
  createdAt: draft.createdAt,
  updatedAt: draft.updatedAt,
  contentLoaded: true,
  latestPublication: null,
  previewRevision: null,
  publishedRevision: null,
  committedRevision: null,
});

/** Builds a summary-only local record (body fetched when the draft is opened). */
export const localDraftFromSummary = (summary: DraftSummary): LocalDraft => ({
  id: summary.id,
  slug: summary.slug,
  frontmatter: summary.frontmatter,
  markdown: "",
  serverRevision: summary.revision,
  localRevision: 0,
  dirty: false,
  syncStatus: "synced",
  lastSyncedAt: null,
  lastError: null,
  baseCommitSha: null,
  baseBlobSha: null,
  createdAt: summary.createdAt,
  updatedAt: summary.updatedAt,
  contentLoaded: false,
  latestPublication: summary.latestPublication,
  previewRevision: null,
  publishedRevision: null,
  committedRevision: null,
});
