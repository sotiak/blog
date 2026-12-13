import { getPostIndexPath, isValidPostDirName } from "@blog/content";
import {
  BASE_BRANCH,
  INTENT_TTL_MS,
  serializedFrontmatterSchema,
  type CreateIntentRequest,
  type IntentPreview,
  type IntentResponse,
  type Publication,
  type PublicationAction,
  type PublicationIntent,
  type SerializedFrontmatter,
} from "../../../shared/contracts";
import { computeLineDiff, renderUnifiedDiff } from "../../../shared/diff";
import {
  badRequest,
  conflict,
  intentConflict,
  intentExpired,
  internalError,
  notFound,
} from "../../lib/errors";
import { listAssets } from "../../repositories/assets";
import { insertAuditLog } from "../../repositories/audit-log";
import { getDraft } from "../../repositories/drafts";
import {
  consumeIntentAndCreatePublication,
  getIntent,
  insertIntent,
} from "../../repositories/publication-intents";
import {
  getLatestPublicationForDraft,
  getPublication,
  getPublicationByIntent,
  updatePublication,
} from "../../repositories/publications";
import { assertStudioBranch, buildStudioBranchName } from "./branch";
import type { PublicationContext } from "./context";
import { planPublicationFiles } from "./files";
import { processPublication } from "./processor";
import { loadSnapshot, writeSnapshot } from "./snapshots";

/**
 * Publication intent creation and confirmation (spec §8, §11.3, §13.2).
 *
 * Intent creation performs read-only GitHub operations (head/file reads) and
 * writes nothing. GitHub writes only happen after `confirm`.
 */

const parseFrontmatter = (draft: {
  frontmatter: unknown;
}): SerializedFrontmatter => {
  const parsed = serializedFrontmatterSchema.safeParse(draft.frontmatter);
  if (!parsed.success) {
    throw badRequest(
      `Draft frontmatter is invalid: ${parsed.error.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }

  return parsed.data;
};

type ResolvedPublication =
  | { kind: "new"; branchName: null }
  | { kind: "existing"; publication: Publication };

const resolvePublication = async (
  context: PublicationContext,
  input: {
    draftId: string;
    action: PublicationAction;
    publicationId?: string;
    draftRevision: number;
  },
): Promise<ResolvedPublication> => {
  const latest = input.publicationId
    ? await getPublication(context.db, input.publicationId)
    : await getLatestPublicationForDraft(context.db, input.draftId);

  if (input.publicationId && !latest) {
    throw notFound("Publication not found.");
  }

  if (!latest) {
    if (input.action === "update_pr") {
      throw conflict("更新対象の Pull Request がありません。");
    }
    return { kind: "new", branchName: null };
  }

  if (latest.draftId !== input.draftId) {
    throw badRequest("Publication does not belong to this draft.");
  }

  // A merged or published publication is finalized. New draft changes are a
  // separate publication with a new branch (spec §14.3).
  if (latest.status === "published" || latest.mergeCommitSha) {
    if (input.action === "update_pr") {
      throw conflict("この公開処理は既にマージ済みです。");
    }
    return { kind: "new", branchName: null };
  }

  if (latest.status === "cancelled") {
    if (input.action === "update_pr") {
      throw conflict("取消済みの公開処理は更新できません。");
    }
    return { kind: "new", branchName: null };
  }

  if (latest.status === "failed") {
    if (input.action === "update_pr") {
      throw conflict(
        "失敗した公開処理は retry で再試行するか、新しい公開処理を開始してください。",
      );
    }
    return { kind: "new", branchName: null };
  }

  if (
    latest.status === "pending_checks" ||
    latest.status === "pending_merge" ||
    latest.status === "pending_deployment"
  ) {
    throw conflict("公開処理が進行中です。完了を待ってください。");
  }

  if (latest.status === "private") {
    throw conflict("前回の公開処理が完了していません。");
  }

  if (latest.prNumber !== null && input.action === "commit") {
    throw conflict(
      "Pull Request が既に存在します。Update PR または Publish を使用してください。",
    );
  }

  if (latest.prNumber !== null && input.action === "create_pr") {
    throw conflict(
      "Pull Request が既に存在します。Update PR または Publish を使用してください。",
    );
  }

  if (input.action === "update_pr" && latest.prNumber === null) {
    throw conflict("更新対象の Pull Request がありません。");
  }

  if (
    input.action === "commit" &&
    latest.commitSha !== null &&
    latest.draftRevision === input.draftRevision
  ) {
    throw conflict("このリビジョンは既にコミットされています。");
  }

  if (
    input.action === "update_pr" &&
    latest.draftRevision === input.draftRevision
  ) {
    throw conflict("前回の公開処理から下書きが変更されていません。");
  }

  return { kind: "existing", publication: latest };
};

const commitMessage = (action: PublicationAction): string => {
  switch (action) {
    case "commit":
      return "content: commit draft";
    case "create_pr":
      return "content: create draft PR";
    case "update_pr":
      return "content: update draft PR";
    case "publish":
      return "content: publish draft";
  }
};

const commitHeadline = (title: string): string => {
  const prefix = "content: ";
  const maxTitleLength = 60;
  const shortTitle =
    title.length > maxTitleLength
      ? `${title.slice(0, maxTitleLength)}…`
      : title;
  return `${prefix}${shortTitle}`;
};

/** Creates a publication intent and its immutable snapshot. */
export const createPublicationIntent = async (
  context: PublicationContext,
  actorId: string,
  request: CreateIntentRequest,
): Promise<IntentResponse> => {
  const draft = await getDraft(context.db, request.draftId);
  if (!draft) {
    throw notFound("Draft not found.");
  }

  if (!isValidPostDirName(draft.slug)) {
    throw badRequest("Draft has an invalid post path.");
  }

  const frontmatter = parseFrontmatter(draft);
  const now = context.now();
  const nowIso = now.toISOString();
  const intentId = context.randomUUID();
  const action = request.action;

  const resolved = await resolvePublication(context, {
    draftId: draft.id,
    action,
    ...(request.publicationId ? { publicationId: request.publicationId } : {}),
    draftRevision: draft.revision,
  });

  const assets = await listAssets(context.db, draft.id);
  const plan = await planPublicationFiles({
    github: context.github,
    bucket: context.bucket,
    draft,
    frontmatter,
    assets,
    baseRef: BASE_BRANCH,
  });

  const baseText = plan.baseIndexContent;

  let targetBranch: string;
  let expectedHeadSha: string | null;

  if (resolved.kind === "existing" && resolved.publication.branchName) {
    targetBranch = resolved.publication.branchName;
    assertStudioBranch(targetBranch, draft.id);
    const head = await context.github.getBranchHead(targetBranch);
    if (head === null) {
      throw conflict(
        "公開処理のブランチが見つかりません。新しい公開処理を開始してください。",
      );
    }
    expectedHeadSha = head;
  } else {
    targetBranch = buildStudioBranchName(draft.id, intentId);
    const baseHead = await context.github.getBranchHead(BASE_BRANCH);
    if (baseHead === null) {
      throw internalError("Base branch head could not be resolved.");
    }
    expectedHeadSha = baseHead;
  }

  const indexChanged =
    plan.indexContent !== baseText || plan.indexChange === "add";
  const hasExistingCommitAtRevision =
    resolved.kind === "existing" &&
    resolved.publication.commitSha !== null &&
    resolved.publication.draftRevision === draft.revision;
  if (
    !indexChanged &&
    plan.images.length === 0 &&
    !hasExistingCommitAtRevision
  ) {
    throw badRequest("公開する変更がありません。");
  }

  const snapshot = await writeSnapshot({
    bucket: context.bucket,
    intentId,
    draftId: draft.id,
    draftRevision: draft.revision,
    action,
    files: plan.snapshotFiles,
    now: nowIso,
  });

  const expiresAt = new Date(now.getTime() + INTENT_TTL_MS).toISOString();
  const intent: PublicationIntent = {
    id: intentId,
    draftId: draft.id,
    draftRevision: draft.revision,
    actorId,
    action,
    snapshotKey: snapshot.snapshotKey,
    snapshotHash: snapshot.snapshotHash,
    targetBranch,
    expectedHeadSha,
    expiresAt,
    confirmedAt: null,
    consumedAt: null,
    createdAt: nowIso,
  };

  await insertIntent(context.db, intent);

  const requiresCommit =
    resolved.kind === "new" ||
    !resolved.publication.commitSha ||
    resolved.publication.draftRevision !== draft.revision;
  const requiresPr =
    action !== "commit" &&
    (resolved.kind === "new" || resolved.publication.prNumber === null);

  const markdownDiff = renderUnifiedDiff(baseText, plan.indexContent, {
    fileLabel: getPostIndexPath(draft.slug),
  });
  const lineDiff = computeLineDiff(baseText, plan.indexContent);

  const preview: IntentPreview = {
    intent,
    action,
    repository:
      `${context.repository.owner}/${context.repository.name}` as IntentPreview["repository"],
    baseBranch: BASE_BRANCH,
    targetBranch,
    expectedHeadSha,
    visibility: "public",
    draftRevision: draft.revision,
    files: plan.fileChanges.filter(
      (file) => file.path !== getPostIndexPath(draft.slug) || indexChanged,
    ),
    images: plan.images,
    markdownDiff: {
      unified: markdownDiff,
      additions: lineDiff.additions,
      deletions: lineDiff.deletions,
    },
    requiresCommit,
    requiresPr,
    enablesAutoMerge: action === "publish",
    warnings: plan.warnings,
    expiresAt,
  };

  return { intent, preview };
};

/** Confirms an intent, consumes it atomically and starts processing. */
export const confirmPublicationIntent = async (
  context: PublicationContext,
  actorId: string,
  intentId: string,
  confirmation: {
    snapshotHash: string;
    targetBranch: string;
    expectedHeadSha: string | null;
  },
): Promise<{ publication: Publication }> => {
  const intent = await getIntent(context.db, intentId);
  if (!intent) {
    throw notFound("Publication intent not found.");
  }

  if (intent.consumedAt) {
    const existing = await getPublicationByIntent(context.db, intentId);
    if (existing) {
      return { publication: existing };
    }
    throw conflict("Publication intent has already been consumed.");
  }

  const now = context.now();
  const nowIso = now.toISOString();

  if (intent.expiresAt <= nowIso) {
    throw intentExpired();
  }

  if (intent.actorId !== actorId) {
    throw intentConflict("Publication intent belongs to another user.");
  }

  if (
    confirmation.snapshotHash !== intent.snapshotHash ||
    confirmation.targetBranch !== intent.targetBranch ||
    confirmation.expectedHeadSha !== intent.expectedHeadSha
  ) {
    throw intentConflict(
      "確認内容が公開対象と一致しません。内容を確認し直してください。",
    );
  }

  const draft = await getDraft(context.db, intent.draftId);
  if (!draft) {
    throw notFound("Draft not found.");
  }

  if (draft.revision !== intent.draftRevision) {
    throw intentConflict(
      "確認後に下書きが変更されました。再度内容を確認してください。",
      { draftRevision: draft.revision },
    );
  }

  // Verify the snapshot bytes still exist and match the approved hash before
  // starting any GitHub write.
  await loadSnapshot({
    bucket: context.bucket,
    snapshotKey: intent.snapshotKey,
    expectedHash: intent.snapshotHash,
  });

  const currentHead =
    (await context.github.getBranchHead(intent.targetBranch)) ??
    (await context.github.getBranchHead(BASE_BRANCH));

  if ((currentHead ?? null) !== intent.expectedHeadSha) {
    throw intentConflict(
      "確認後に Head SHA が変更されました。承認は無効です。再度内容を確認してください。",
      { expectedHeadSha: intent.expectedHeadSha, currentHead },
    );
  }

  const publicationId = context.randomUUID();
  const consumeResult = await consumeIntentAndCreatePublication(context.db, {
    intentId,
    publicationId,
    idempotencyKey: `intent:${intentId}`,
    status: "private",
    branchName: intent.targetBranch,
    now: nowIso,
  });

  if (consumeResult.kind === "already_consumed") {
    const existing =
      consumeResult.publicationId === null
        ? await getPublicationByIntent(context.db, intentId)
        : await getPublication(context.db, consumeResult.publicationId);
    if (existing) {
      return { publication: existing };
    }
    throw conflict("Publication intent has already been consumed.");
  }

  if (consumeResult.kind === "expired") {
    throw intentExpired();
  }

  if (consumeResult.kind === "not_found") {
    throw notFound("Publication intent not found.");
  }

  if (consumeResult.kind === "race") {
    throw conflict("Publication intent is being consumed. Try again.");
  }

  await insertAuditLog(context.db, {
    id: context.randomUUID(),
    actorId,
    action: intent.action,
    draftId: intent.draftId,
    draftRevision: intent.draftRevision,
    snapshotHash: intent.snapshotHash,
    result: "started",
    commitSha: null,
    prNumber: null,
    errorCode: null,
    createdAt: nowIso,
  });

  try {
    await processPublication(context, publicationId);
  } catch (error) {
    const code =
      error instanceof Error && "code" in error
        ? String((error as { code: unknown }).code)
        : "processing_failed";

    await updatePublication(
      context.db,
      publicationId,
      { status: "failed", errorCode: code },
      context.now().toISOString(),
    );

    await insertAuditLog(context.db, {
      id: context.randomUUID(),
      actorId,
      action: intent.action,
      draftId: intent.draftId,
      draftRevision: intent.draftRevision,
      snapshotHash: intent.snapshotHash,
      result: "failed",
      commitSha: null,
      prNumber: null,
      errorCode: code,
      createdAt: context.now().toISOString(),
    });
  }

  const publication = await getPublication(context.db, publicationId);
  if (!publication) {
    throw internalError("Publication record was not created.");
  }

  return { publication };
};

/** Builds the PR body without private draft content (spec §14.6). */
export const buildPullRequestBody = (input: {
  draftId: string;
  publicationId: string;
  snapshotHash: string;
  action: string;
}): string =>
  [
    "Studio publication",
    "",
    `- Draft: ${input.draftId}`,
    `- Snapshot: ${input.snapshotHash}`,
    `- Action: ${input.action}`,
    `- Publication: ${input.publicationId}`,
    "",
    "This pull request is managed by Blog Studio. Do not merge it manually.",
  ].join("\n");

export { commitHeadline, commitMessage };
