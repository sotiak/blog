import { Alert } from "../../components/ui";
import { Button } from "../../components/ui/button";
import type { LocalDraft } from "../../storage/draft-model";
import {
  getPublishActionAvailability,
  OFFLINE_DISABLED_REASON,
} from "./publication-view";
import type { PublicationController } from "./use-publication";

/**
 * Publication action buttons (Commit / Draft PR / Publish).
 *
 * Rendered at the top of the consolidated publication card so they are visible
 * immediately after the metadata dialog opens. `.publish-action-button` is kept
 * for the Playwright suite. Buttons are disabled while offline, while the draft
 * has an unresolved conflict, and while a publication is in flight.
 */
export type PublishActionButtonsProps = {
  record: LocalDraft;
  online: boolean;
  controller: PublicationController;
};

export const PublishActionButtons = ({
  record,
  online,
  controller,
}: PublishActionButtonsProps) => {
  const availability = getPublishActionAvailability(record);
  const conflictBlocked = record.syncStatus === "conflict";
  const actionInFlight = controller.preparingAction !== null;

  return (
    <div className="flex flex-col gap-2" aria-label="公開操作">
      <p className="text-muted text-xs">
        各操作は確認画面を経てから GitHub に書き込みます。Save / Sync では
        GitHub に書き込みません。
      </p>

      <div className="grid grid-cols-2 gap-2">
        {availability.map((entry) => {
          const offline = !online;
          const disabled =
            entry.disabled || offline || conflictBlocked || actionInFlight;
          const reason = offline
            ? OFFLINE_DISABLED_REASON
            : conflictBlocked
              ? "同期の競合を解決してから公開してください。"
              : entry.reason;

          return (
            <Button
              key={entry.action}
              size="sm"
              fullWidth
              variant={entry.action === "publish" ? "default" : "outline"}
              className="publish-action-button"
              isDisabled={disabled}
              aria-description={reason ?? undefined}
              onClick={() => void controller.startIntent(entry.action)}
            >
              {entry.label}
            </Button>
          );
        })}
      </div>

      {conflictBlocked ? (
        <Alert status="danger" className="text-xs" role="alert">
          <Alert.Content>
            <Alert.Description>
              同期の競合があります。解消するまで公開できません。
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {!online ? (
        <Alert status="warning" className="text-xs" role="alert">
          <Alert.Content>
            <Alert.Description>{OFFLINE_DISABLED_REASON}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {controller.intentError ? (
        <p className="text-danger text-xs" role="alert">
          {controller.intentError}
        </p>
      ) : null}
    </div>
  );
};
