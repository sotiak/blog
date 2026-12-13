import { useCallback, useEffect, useRef, useState } from "react";
import type {
  IntentResponse,
  PublicationAction,
  PublicationStatusResponse,
  PublicationSummary,
} from "../../../shared/contracts";
import { api } from "../../api";
import { applyPublicationTracking } from "../../storage/draft-record";
import { getLocalDraft, putLocalDraft } from "../../storage/draft-repository";
import { describeApiError } from "../../sync/api-errors";
import { isOnline, syncBeforePublication } from "../../sync/sync-service";

export type PublicationController = {
  intent: IntentResponse | null;
  intentError: string | null;
  preparingAction: PublicationAction | null;
  confirming: boolean;
  busy: boolean;
  startIntent: (action: PublicationAction) => Promise<void>;
  confirmIntent: () => Promise<void>;
  dismissIntent: () => void;
};

/**
 * Publication intent controller (spec §8, §9).
 *
 * Creating an intent only reads GitHub; GitHub writes happen on the explicit
 * confirmation call. Closing the confirmation dialog performs no write and
 * never resumes a publication automatically. The latest known publication
 * status is fetched once per draft open so the property zone can show the
 * derived visibility without polling in the background.
 */
export const usePublication = (
  draftId: string | null,
  options: { latestPublication: PublicationSummary | null },
): PublicationController => {
  const [intent, setIntent] = useState<IntentResponse | null>(null);
  const [intentError, setIntentError] = useState<string | null>(null);
  const [preparingAction, setPreparingAction] =
    useState<PublicationAction | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { latestPublication } = options;
  const latestPublicationRef = useRef<PublicationSummary | null>(
    latestPublication,
  );

  useEffect(() => {
    latestPublicationRef.current = latestPublication;
  }, [latestPublication]);

  const applyTracking = useCallback(
    async (status: PublicationStatusResponse): Promise<void> => {
      const record = await getLocalDraft(status.publication.draftId);
      if (record) {
        await putLocalDraft(applyPublicationTracking(record, status));
      }
    },
    [],
  );

  const fetchStatus = useCallback(
    async (publicationId: string): Promise<void> => {
      try {
        const status = await api.getPublication(publicationId);
        await applyTracking(status);
      } catch {
        // A failed refresh keeps the locally known visibility state.
      }
    },
    [applyTracking],
  );

  // Load the latest known publication state once when the draft changes.
  useEffect(() => {
    setIntent(null);
    setIntentError(null);

    if (!draftId) return;
    const publication = latestPublicationRef.current;
    if (!publication) return;

    let disposed = false;
    void (async () => {
      if (disposed) return;
      await fetchStatus(publication.id);
    })();

    return () => {
      disposed = true;
    };
  }, [draftId, fetchStatus]);

  const startIntent = useCallback(
    async (action: PublicationAction): Promise<void> => {
      if (!draftId) return;
      setIntentError(null);

      if (!isOnline()) {
        setIntentError(
          "オフラインのため公開操作はできません。オンラインで内容を確認し直してください。",
        );
        return;
      }

      setPreparingAction(action);
      try {
        const ready = await syncBeforePublication(draftId);
        if (!ready.ok) {
          setIntentError(ready.message);
          return;
        }

        const publicationId =
          action === "update_pr"
            ? (latestPublicationRef.current?.id ?? undefined)
            : undefined;
        const response = await api.createIntent({
          draftId,
          action,
          ...(publicationId ? { publicationId } : {}),
        });
        setIntent(response);
      } catch (error) {
        setIntentError(describeApiError(error));
      } finally {
        setPreparingAction(null);
      }
    },
    [draftId],
  );

  const confirmIntent = useCallback(async (): Promise<void> => {
    if (!intent) return;
    setConfirming(true);
    setIntentError(null);

    try {
      const response = await api.confirmIntent(intent.intent.id, {
        snapshotHash: intent.preview.intent.snapshotHash,
        targetBranch: intent.preview.targetBranch,
        expectedHeadSha: intent.preview.expectedHeadSha,
      });

      setIntent(null);
      await fetchStatus(response.publication.id);
    } catch (error) {
      setIntentError(describeApiError(error));
    } finally {
      setConfirming(false);
    }
  }, [intent, fetchStatus]);

  const dismissIntent = useCallback(() => {
    setIntent(null);
    setIntentError(null);
  }, []);

  const busy = preparingAction !== null || confirming;

  return {
    intent,
    intentError,
    preparingAction,
    confirming,
    busy,
    startIntent,
    confirmIntent,
    dismissIntent,
  };
};
