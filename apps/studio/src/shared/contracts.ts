import { isValidPostDirName } from "@blog/content/paths";
import {
  MAX_TAXONOMY_ID_LENGTH,
  isValidTaxonomyId,
} from "@blog/content/taxonomy";
import { z } from "zod";

/**
 * API contracts shared by the Studio client and Worker.
 *
 * Spec §13: API contract Zod schemas live in apps/studio/src/shared. The
 * server validates requests with these schemas, and the client derives its
 * request/response types from them so the two cannot drift.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Repository that stores published content. */
export const GITHUB_REPOSITORY = "sotiak/blog";

/** Branch that published content is merged into. */
export const BASE_BRANCH = "master";

/** Branch namespace reserved for Studio publications (spec §14.3). */
export const STUDIO_BRANCH_PREFIX = "studio/";

/** Snapshot format version stored in R2. */
export const SNAPSHOT_VERSION = 1;

/** Maximum image upload size (spec §10.4 leaves the exact limit to us). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Publication intent lifetime (spec §11.3 requires an expiry). */
export const INTENT_TTL_MS = 15 * 60 * 1000;

/** Allowed image MIME types and their required file signature. */
export const IMAGE_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const isoDateTimeSchema = z.iso.datetime();

export const uuidSchema = z.uuid();

/** A post directory name (the value stored in drafts.slug). */
export const postDirNameSchema = z
  .string()
  .min(1)
  .max(200)
  .refine(isValidPostDirName, {
    message: "Invalid post directory name.",
  });

/** A slug segment used when creating a new post. */
export const postSlugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message:
      "Use lowercase letters, digits and single hyphens (for example `hello-world`).",
  });

export const shaSchema = z
  .string()
  .regex(/^[0-9a-f]{40}$/, { message: "Expected a 40-character git SHA." });

export const snapshotHashSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, { message: "Expected a SHA-256 hex digest." });

// ---------------------------------------------------------------------------
// Frontmatter
// ---------------------------------------------------------------------------

/**
 * Frontmatter as transported over the API and stored in D1.
 *
 * This mirrors `postSchema` but keeps `created` as an ISO string because JSON
 * has no Date transport type.
 */
/**
 * URL-safe category/tag identifier.
 *
 * Values are author-defined (no curated allowlist) but become URL segments on
 * the public site, so whitespace and Unicode are rejected.
 */
export const taxonomyIdSchema = z.string().superRefine((value, context) => {
  if (!isValidTaxonomyId(value)) {
    context.addIssue({
      code: "custom",
      message: `Category values must be 1-${MAX_TAXONOMY_ID_LENGTH} URL-safe characters.`,
    });
  }
});

/**
 * Legacy drafts stored a `tags` field. Strip it before validation so removing
 * tags from the model does not break existing local drafts.
 */
const stripLegacyTags = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value;
  }

  const record = { ...(value as Record<string, unknown>) };
  delete record.tags;
  return record;
};

export const serializedFrontmatterSchema = z.preprocess(
  stripLegacyTags,
  z.strictObject({
    title: z.string().min(1).max(200),
    description: z.string().max(2000),
    created: isoDateTimeSchema,
    draft: z.boolean(),
    id: z.string().min(1).max(200),
    categories: z.array(taxonomyIdSchema).min(1),
  }),
);

export type SerializedFrontmatter = z.infer<typeof serializedFrontmatterSchema>;

// ---------------------------------------------------------------------------
// Sync and publication status
// ---------------------------------------------------------------------------

export const SYNC_STATUSES = [
  "saved_locally",
  "syncing",
  "synced",
  "offline",
  "conflict",
  "error",
] as const;

export const syncStatusSchema = z.enum(SYNC_STATUSES);
export type SyncStatus = z.infer<typeof syncStatusSchema>;

/**
 * Publication state (spec §15).
 *
 * `private` is the implicit state of a draft that has never been written to
 * GitHub. `failed` and `cancelled` are terminal for a publication record but
 * do not delete already-public information.
 */
export const PUBLICATION_STAGES = [
  "private",
  "committed",
  "draft_pr",
  "preview_ready",
  "pending_checks",
  "pending_merge",
  "pending_deployment",
  "published",
  "failed",
  "cancelled",
] as const;

export const publicationStageSchema = z.enum(PUBLICATION_STAGES);
export type PublicationStage = z.infer<typeof publicationStageSchema>;

/** User-facing visibility status (spec §15.2). */
export const VISIBILITY_STATUSES = [
  "private",
  "committed",
  "draft_pr",
  "preview_available",
  "publishing",
  "published",
  "unpublished_changes",
] as const;

export const visibilityStatusSchema = z.enum(VISIBILITY_STATUSES);
export type VisibilityStatus = z.infer<typeof visibilityStatusSchema>;

export const PUBLICATION_ACTIONS = [
  "commit",
  "create_pr",
  "update_pr",
  "publish",
] as const;

export const publicationActionSchema = z.enum(PUBLICATION_ACTIONS);
export type PublicationAction = z.infer<typeof publicationActionSchema>;

/** Actions that the client can request through publication intents. */
export const ACTION_LABELS: Readonly<Record<PublicationAction, string>> = {
  commit: "Commit",
  create_pr: "Draft PR 作成",
  update_pr: "PR 更新",
  publish: "Publish",
};

export const syncStatusLabels: Readonly<Record<SyncStatus, string>> = {
  saved_locally: "端末に保存済み",
  syncing: "同期中",
  synced: "同期済み",
  offline: "オフライン",
  conflict: "競合",
  error: "エラー",
};

export const publicationStageLabels: Readonly<
  Record<PublicationStage, string>
> = {
  private: "非公開",
  committed: "GitHub 反映済み",
  draft_pr: "Draft PR 作成済み",
  preview_ready: "Preview 利用可能",
  pending_checks: "チェック待ち",
  pending_merge: "マージ待ち",
  pending_deployment: "デプロイ待ち",
  published: "本番公開済み",
  failed: "失敗",
  cancelled: "取消済み",
};

export const visibilityLabels: Readonly<Record<VisibilityStatus, string>> = {
  private: "非公開",
  committed: "GitHub 反映済み",
  draft_pr: "Draft PR 作成済み",
  preview_available: "Preview 利用可能",
  publishing: "公開処理中",
  published: "本番公開済み",
  unpublished_changes: "未公開の変更あり",
};

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

export const draftSchema = z.object({
  id: uuidSchema,
  /** Post directory name under content/posts. Never changed implicitly. */
  slug: postDirNameSchema,
  frontmatter: serializedFrontmatterSchema,
  markdown: z.string(),
  revision: z.number().int().nonnegative(),
  baseCommitSha: z.string().nullable(),
  baseBlobSha: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export type Draft = z.infer<typeof draftSchema>;

export const publicationSummarySchema = z.object({
  id: uuidSchema,
  draftId: uuidSchema,
  action: publicationActionSchema,
  stage: publicationStageSchema,
  draftRevision: z.number().int().nonnegative(),
  branchName: z.string().nullable(),
  commitSha: z.string().nullable(),
  prNumber: z.number().int().positive().nullable(),
  previewUrl: z.string().url().nullable(),
  updatedAt: isoDateTimeSchema,
});

export type PublicationSummary = z.infer<typeof publicationSummarySchema>;

export const draftSummarySchema = draftSchema
  .pick({
    id: true,
    slug: true,
    frontmatter: true,
    revision: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    latestPublication: publicationSummarySchema.nullable(),
  });

export type DraftSummary = z.infer<typeof draftSummarySchema>;

export const createDraftRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  slug: postSlugSchema,
  description: z.string().max(2000).default(""),
  categories: z.array(taxonomyIdSchema).min(1).default(["tech"]),
  markdown: z.string().default(""),
});

export type CreateDraftRequest = z.input<typeof createDraftRequestSchema>;

export const updateDraftRequestSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    markdown: z.string().optional(),
    frontmatter: serializedFrontmatterSchema.optional(),
  })
  .refine(
    (value) => value.markdown !== undefined || value.frontmatter !== undefined,
    { message: "At least one of markdown or frontmatter is required." },
  );

export type UpdateDraftRequest = z.infer<typeof updateDraftRequestSchema>;

export const draftListResponseSchema = z.object({
  drafts: z.array(draftSummarySchema),
});

export type DraftListResponse = z.infer<typeof draftListResponseSchema>;

export const draftResponseSchema = z.object({ draft: draftSchema });
export type DraftResponse = z.infer<typeof draftResponseSchema>;

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

export const assetSchema = z.object({
  id: uuidSchema,
  draftId: uuidSchema,
  objectKey: z.string().min(1),
  filename: z.string().min(1).max(255),
  contentType: z.enum(IMAGE_CONTENT_TYPES),
  size: z.number().int().positive().max(MAX_IMAGE_BYTES),
  createdAt: isoDateTimeSchema,
});

export type Asset = z.infer<typeof assetSchema>;

export const assetResponseSchema = z.object({ asset: assetSchema });

export const assetListResponseSchema = z.object({
  assets: z.array(assetSchema),
});

// ---------------------------------------------------------------------------
// Publication intents and publications
// ---------------------------------------------------------------------------

export const publicationIntentSchema = z.object({
  id: uuidSchema,
  draftId: uuidSchema,
  draftRevision: z.number().int().nonnegative(),
  actorId: z.string().min(1),
  action: publicationActionSchema,
  snapshotKey: z.string().min(1),
  snapshotHash: snapshotHashSchema,
  targetBranch: z.string().min(1),
  expectedHeadSha: shaSchema.nullable(),
  expiresAt: isoDateTimeSchema,
  confirmedAt: isoDateTimeSchema.nullable(),
  consumedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});

export type PublicationIntent = z.infer<typeof publicationIntentSchema>;

export const fileChangeSchema = z.object({
  path: z.string().min(1),
  change: z.enum(["add", "modify", "delete"]),
  /** Bytes for images; Markdown files omit this. */
  size: z.number().int().nonnegative().optional(),
  contentType: z.string().optional(),
});

export const imageChangeSchema = z.object({
  filename: z.string().min(1),
  contentType: z.string().min(1),
  size: z.number().int().nonnegative(),
  change: z.enum(["add", "modify"]),
  /** Object key in R2 for the draft asset. */
  assetId: uuidSchema.optional(),
});

export const markdownDiffSchema = z.object({
  unified: z.string(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
});

export const intentPreviewSchema = z.object({
  intent: publicationIntentSchema,
  action: publicationActionSchema,
  repository: z.literal(GITHUB_REPOSITORY),
  baseBranch: z.literal(BASE_BRANCH),
  targetBranch: z.string().min(1),
  expectedHeadSha: shaSchema.nullable(),
  /** Repository visibility warning shown on the confirmation screen. */
  visibility: z.literal("public"),
  draftRevision: z.number().int().nonnegative(),
  files: z.array(fileChangeSchema),
  images: z.array(imageChangeSchema),
  markdownDiff: markdownDiffSchema,
  requiresCommit: z.boolean(),
  requiresPr: z.boolean(),
  enablesAutoMerge: z.boolean(),
  warnings: z.array(z.string()),
  expiresAt: isoDateTimeSchema,
});

export type IntentPreview = z.infer<typeof intentPreviewSchema>;

export const createIntentRequestSchema = z.object({
  draftId: uuidSchema,
  action: publicationActionSchema,
  /** Target publication for update_pr / publish with an existing PR. */
  publicationId: uuidSchema.optional(),
});

export type CreateIntentRequest = z.infer<typeof createIntentRequestSchema>;

export const confirmIntentRequestSchema = z.object({
  /** Echo of the snapshot the user approved. */
  snapshotHash: snapshotHashSchema,
  targetBranch: z.string().min(1),
  expectedHeadSha: shaSchema.nullable(),
});

export type ConfirmIntentRequest = z.infer<typeof confirmIntentRequestSchema>;

export const publicationSchema = z.object({
  id: uuidSchema,
  intentId: uuidSchema,
  draftId: uuidSchema,
  draftRevision: z.number().int().nonnegative(),
  idempotencyKey: z.string().min(1),
  action: publicationActionSchema,
  snapshotKey: z.string().min(1),
  snapshotHash: snapshotHashSchema,
  status: publicationStageSchema,
  branchName: z.string().nullable(),
  commitSha: z.string().nullable(),
  prNumber: z.number().int().positive().nullable(),
  previewUrl: z.string().url().nullable(),
  mergeCommitSha: z.string().nullable(),
  deploymentId: z.string().nullable(),
  errorCode: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export type Publication = z.infer<typeof publicationSchema>;

export const checkRunSchema = z.object({
  name: z.string(),
  status: z.enum([
    "queued",
    "in_progress",
    "completed",
    "waiting",
    "requested",
    "pending",
  ]),
  conclusion: z
    .enum([
      "success",
      "failure",
      "neutral",
      "cancelled",
      "skipped",
      "timed_out",
      "action_required",
    ])
    .nullable(),
  detailsUrl: z.string().url().nullable(),
});

export type CheckRun = z.infer<typeof checkRunSchema>;

export const publicationTrackingSchema = z.object({
  commitUrl: z.string().url().nullable(),
  prUrl: z.string().url().nullable(),
  previewUrl: z.string().url().nullable(),
  checks: z.array(checkRunSchema),
  mergeState: z.enum([
    "unknown",
    "open",
    "auto_merge_enabled",
    "merged",
    "closed",
  ]),
  mergeCommitSha: z.string().nullable(),
  deploymentStatus: z.enum(["unknown", "pending", "success", "failure"]),
  deploymentId: z.string().nullable(),
  error: z.string().nullable(),
});

export type PublicationTracking = z.infer<typeof publicationTrackingSchema>;

export const revisionTrackingSchema = z.object({
  latestDraftRevision: z.number().int().nonnegative(),
  syncedRevision: z.number().int().nonnegative(),
  committedRevision: z.number().int().nonnegative().nullable(),
  previewRevision: z.number().int().nonnegative().nullable(),
  publishedRevision: z.number().int().nonnegative().nullable(),
});

export type RevisionTracking = z.infer<typeof revisionTrackingSchema>;

export const publicationStatusResponseSchema = z.object({
  publication: publicationSchema,
  tracking: publicationTrackingSchema,
  revisions: revisionTrackingSchema,
  visibility: visibilityStatusSchema,
});

export type PublicationStatusResponse = z.infer<
  typeof publicationStatusResponseSchema
>;

export const publicationListResponseSchema = z.object({
  publications: z.array(publicationSchema),
});

export const intentResponseSchema = z.object({
  intent: publicationIntentSchema,
  preview: intentPreviewSchema,
});

export type IntentResponse = z.infer<typeof intentResponseSchema>;

export const publicationResponseSchema = z.object({
  publication: publicationSchema,
});

export type PublicationResponse = z.infer<typeof publicationResponseSchema>;

/** @deprecated Retained for the confirm endpoint; same shape as publicationResponseSchema. */
export const confirmIntentResponseSchema = publicationResponseSchema;

export type ConfirmIntentResponse = z.infer<typeof confirmIntentResponseSchema>;

// ---------------------------------------------------------------------------
// Taxonomy suggestions
// ---------------------------------------------------------------------------

/**
 * A category value with its display label and usage count.
 *
 * Studio collects candidates from published posts (GitHub) and local drafts so
 * authors can reuse existing values while still entering new ones freely.
 */
export const taxonomySuggestionSchema = z.object({
  value: z.string().min(1),
  label: z.string().min(1),
  count: z.number().int().nonnegative(),
});

export type TaxonomySuggestion = z.infer<typeof taxonomySuggestionSchema>;

export const taxonomyResponseSchema = z.object({
  categories: z.array(taxonomySuggestionSchema),
  /** Number of published posts included in the suggestion counts. */
  publishedPostCount: z.number().int().nonnegative(),
  /** Number of local drafts included in the suggestion counts. */
  draftCount: z.number().int().nonnegative(),
});

export type TaxonomyResponse = z.infer<typeof taxonomyResponseSchema>;

// ---------------------------------------------------------------------------
// Published posts (GitHub-backed content API)
// ---------------------------------------------------------------------------

export const publishedPostSummarySchema = z.object({
  /** Repository-relative path of the Markdown file. */
  path: z.string().min(1),
  dirName: postDirNameSchema,
  title: z.string(),
  description: z.string(),
  created: isoDateTimeSchema.nullable(),
  categories: z.array(z.string()),
  draft: z.boolean(),
  sha: z.string().min(1),
  htmlUrl: z.string().url().nullable(),
});

export type PublishedPostSummary = z.infer<typeof publishedPostSummarySchema>;

export const publishedPostSchema = publishedPostSummarySchema.extend({
  markdown: z.string(),
  /** Parsed frontmatter, or null when the file is not a valid post. */
  frontmatter: serializedFrontmatterSchema.nullable(),
  warnings: z.array(z.string()),
});

export type PublishedPost = z.infer<typeof publishedPostSchema>;

export const publishedPostListResponseSchema = z.object({
  posts: z.array(publishedPostSummarySchema),
});

export const publishedPostResponseSchema = z.object({
  post: publishedPostSchema,
});

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export const API_ERROR_CODES = [
  "bad_request",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "revision_conflict",
  "intent_conflict",
  "intent_expired",
  "precondition_failed",
  "github_error",
  "rate_limited",
  "offline_required_online",
  "unsupported_media_type",
  "payload_too_large",
  "internal_error",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const apiErrorSchema = z.object({
  error: z.string(),
  code: z.enum(API_ERROR_CODES),
  /** Endpoint-specific details (never contains private draft bodies). */
  details: z.record(z.string(), z.unknown()).optional(),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export const conflictDetailsSchema = z.object({
  serverDraft: draftSchema,
});

export type ConflictDetails = z.infer<typeof conflictDetailsSchema>;

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  environment: z.enum(["development", "preview", "production"]),
  githubConfigured: z.boolean(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
