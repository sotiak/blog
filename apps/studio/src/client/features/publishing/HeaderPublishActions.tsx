import {
  GitCommitHorizontal,
  GitPullRequestArrow,
  GitPullRequestCreate,
  Rocket,
} from "lucide-react";
import { Tooltip } from "../../components/ui";
import { Button } from "../../components/ui/button";
import type { LocalDraft } from "../../storage/draft-model";
import {
  getPublishActionAvailability,
  OFFLINE_DISABLED_REASON,
} from "./publication-view";
import type { PublicationController } from "./use-publication";

/** Compact Git publication actions for the editor header (md+ only). */
export type HeaderPublishActionsProps = {
  record: LocalDraft;
  online: boolean;
  controller: PublicationController;
};

export const HeaderPublishActions = ({
  record,
  online,
  controller,
}: HeaderPublishActionsProps) => {
  const availability = getPublishActionAvailability(record);
  const conflictBlocked = record.syncStatus === "conflict";
  const actionInFlight = controller.preparingAction !== null;

  return (
    <div className="hidden items-center gap-1 md:flex" aria-label="Git 操作">
      {controller.intentError ? (
        <p className="text-danger max-w-48 truncate text-xs" role="alert">
          {controller.intentError}
        </p>
      ) : null}
      {availability.map((entry) => {
        const Icon =
          entry.action === "commit"
            ? GitCommitHorizontal
            : entry.action === "create_pr"
              ? GitPullRequestCreate
              : entry.action === "update_pr"
                ? GitPullRequestArrow
                : Rocket;
        const disabled =
          entry.disabled || !online || conflictBlocked || actionInFlight;
        const reason = !online
          ? OFFLINE_DISABLED_REASON
          : conflictBlocked
            ? "同期の競合を解決してから公開してください。"
            : entry.reason;
        return (
          <Tooltip key={entry.action} delay={300}>
            <Button
              size="icon-sm"
              variant={entry.action === "publish" ? "default" : "ghost"}
              className="publish-action-button"
              aria-label={entry.label}
              isDisabled={disabled}
              aria-description={reason ?? undefined}
              onClick={() => void controller.startIntent(entry.action)}
            >
              <Icon aria-hidden="true" />
            </Button>
            <Tooltip.Content>{entry.label}</Tooltip.Content>
          </Tooltip>
        );
      })}
    </div>
  );
};
