import { getPostUrlPath } from "@blog/content";
import {
  ACTION_LABELS,
  visibilityLabels,
  type IntentPreview,
  type PublicationAction,
  type VisibilityStatus,
} from "../../../shared/contracts";
import {
  deriveVisibility,
  isInFlightStage,
} from "../../../shared/publication-state";
import type { LocalDraft } from "../../storage/draft-model";

/**
 * Publication view-model helpers.
 *
 * Sync state and publication state are independent (ADR 0017). These helpers
 * derive what the UI shows and which explicit operations are currently allowed;
 * they never perform I/O and never enable an action automatically.
 */

/** Public site origin (apps/blog `site`). */
const PUBLIC_SITE_ORIGIN = "https://blog.736b.moe";

/** Maximum title length used by the server for commit headlines. */
const COMMIT_HEADLINE_MAX_TITLE = 60;

/**
 * Mirrors the server's `commitHeadline` so the confirmation screen shows the
 * same planned commit headline as the publication processor.
 */
export const formatCommitHeadline = (title: string): string => {
  const trimmed = title.trim();
  const shortTitle =
    trimmed.length > COMMIT_HEADLINE_MAX_TITLE
      ? `${trimmed.slice(0, COMMIT_HEADLINE_MAX_TITLE)}…`
      : trimmed;
  return `content: ${shortTitle}`;
};

/** Planned public URL for a post directory. */
export const getPlannedPublicUrl = (slug: string): string => {
  try {
    return `${PUBLIC_SITE_ORIGIN}${getPostUrlPath(slug)}`;
  } catch {
    return `${PUBLIC_SITE_ORIGIN}/posts/${slug}`;
  }
};

/** Revision treated as the latest draft revision for visibility comparison. */
const effectiveDraftRevision = (record: LocalDraft): number =>
  record.dirty ? record.serverRevision + 1 : record.serverRevision;

/** Derives the user-facing visibility status of a draft. */
export const deriveRecordVisibility = (record: LocalDraft): VisibilityStatus =>
  deriveVisibility({
    latestStage: record.latestPublication?.stage ?? null,
    draftRevision: effectiveDraftRevision(record),
    previewRevision: record.previewRevision,
    publishedRevision: record.publishedRevision,
  });

/** Japanese label for the derived visibility status. */
export const formatRecordVisibility = (record: LocalDraft): string =>
  visibilityLabels[deriveRecordVisibility(record)];

/** Japanese label for a publication action. */
export const formatActionLabel = (action: PublicationAction): string =>
  ACTION_LABELS[action];

/** Remaining lifetime of a publication intent in milliseconds. */
export const getIntentRemainingMs = (
  expiresAt: string,
  now: number = Date.now(),
): number => Math.max(0, new Date(expiresAt).getTime() - now);

/** Formats a remaining duration as `m:ss`. */
export const formatRemainingDuration = (remainingMs: number): string => {
  if (remainingMs <= 0) return "期限切れ";
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `残り ${minutes}:${seconds.toString().padStart(2, "0")}`;
};

export type PublishActionAvailability = {
  action: PublicationAction;
  label: string;
  disabled: boolean;
  reason: string | null;
};

const prExistsForStage = (stage: string | null): boolean =>
  stage === "draft_pr" ||
  stage === "preview_ready" ||
  stage === "pending_checks" ||
  stage === "pending_merge";

/**
 * Returns which explicit publication actions are available.
 *
 * Publishing is an explicit user decision: nothing here is triggered
 * automatically, and every action opens a confirmation screen.
 */
export const getPublishActionAvailability = (
  record: LocalDraft,
): PublishActionAvailability[] => {
  const stage = record.latestPublication?.stage ?? null;
  const inFlight = stage !== null && isInFlightStage(stage);
  const prExists = prExistsForStage(stage);

  const entry = (
    action: PublicationAction,
    disabledReason: string | null,
  ): PublishActionAvailability => ({
    action,
    label: formatActionLabel(action),
    disabled: disabledReason !== null,
    reason: disabledReason,
  });

  const inFlightReason = inFlight ? "公開処理の完了を待ってください。" : null;

  return [
    entry(
      "commit",
      inFlightReason ??
        (prExists ? "PR が存在するため Commit は使用できません。" : null),
    ),
    entry(
      "create_pr",
      inFlightReason ??
        (prExists ? "PR が存在するため Update PR を使用してください。" : null),
    ),
    entry(
      "update_pr",
      inFlightReason ?? (prExists ? null : "更新対象の PR がありません。"),
    ),
    entry("publish", inFlightReason),
  ];
};

/** Actions the user must not invoke while offline (spec §8.6). */
export const OFFLINE_DISABLED_REASON =
  "オフラインのため公開操作はできません。オンラインで内容を確認し直してください。";

export type PublishIntentWarning = {
  id: string;
  message: string;
  tone: "warning" | "danger" | "info";
};

/** Builds the confirmation-screen warnings (spec §8.2, §8.4). */
export const buildIntentWarnings = (
  preview: IntentPreview,
): PublishIntentWarning[] => {
  const warnings: PublishIntentWarning[] = [
    {
      id: "public-repository",
      message: `${preview.repository} は Public リポジトリです。コミット・PR・画像は公開情報として扱われます。`,
      tone: "warning",
    },
  ];

  if (preview.enablesAutoMerge) {
    warnings.push({
      id: "auto-merge",
      message:
        "Publish は自動マージと本番デプロイを実行します。承認したスナップショットのみがマージ対象です。",
      tone: "danger",
    });
  }

  for (const [index, message] of preview.warnings.entries()) {
    warnings.push({
      id: `server-warning-${index}`,
      message,
      tone: "warning",
    });
  }

  return warnings;
};
