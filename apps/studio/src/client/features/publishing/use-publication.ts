import { useCallback, useEffect, useRef, useState } from "react";
import type {
  IntentResponse,
  Publication,
  PublicationAction,
  PublicationStatusResponse,
  PublicationSummary,
} from "../../../shared/contracts";
import {
  isInFlightStage,
  isTerminalStage,
} from "../../../shared/publication-state";
import { api } from "../../api";
import {
  applyPublicationSummary,
  applyPublicationTracking,
} from "../../storage/draft-record";
import { getLocalDraft, putLocalDraft } from "../../storage/draft-repository";
import { describeApiError } from "../../sync/api-errors";
import { isOnline, syncBeforePublication } from "../../sync/sync-service";

/** Poll interval for an in-flight publication (spec §8.5). */
const PUBLICATION_POLL_INTERVAL_MS = 5_000;

/** Maximum polling attempts before giving up (5 minutes). */
const MAX_POLL_ATTEMPTS = 60;

export type PublicationController = {
  intent: IntentResponse | null;
  intentError: string | null;
  preparingAction: PublicationAction | null;
  confirming: boolean;
  tracking: PublicationStatusResponse | null;
  publications: Publication[];
  activePublicationId: string | null;
  lastError: string | null;
  busy: boolean;
  startIntent: (action: PublicationAction) => Promise<void>;
  confirmIntent: () => Promise<void>;
  dismissIntent: () => void;
  refresh: () => Promise<void>;
  retry: (publicationId: string) => Promise<void>;
  cancel: (publicationId: string) => Promise<void>;
};

const toSummary = (publication: Publication): PublicationSummary => ({
  id: publication.id,
  draftId: publication.draftId,
  action: publication.action,
  stage: publication.status,
  draftRevision: publication.draftRevision,
  branchName: publication.branchName,
  commitSha: publication.commitSha,
  prNumber: publication.prNumber,
  previewUrl: publication.previewUrl,
  updatedAt: publication.updatedAt,
});

const latestOf = (publications: readonly Publication[]): Publication | null => {
  if (publications.length === 0) return null;
  return (
    [...publications].sort((left, right) =>
      left.createdAt < right.createdAt
        ? 1
        : left.createdAt > right.createdAt
          ? -1
          : 0,
    )[0] ?? null
  );
};

/**
 * Publication intent and tracking controller (spec §8, §9, §15).
 *
 * Creating an intent only reads GitHub; GitHub writes happen on the explicit
 * confirmation call. Closing the confirmation dialog performs no write and
 * never resumes a publication automatically.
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
  const [tracking, setTracking] = useState<PublicationStatusResponse | null>(
    null,
  );
  const [publications, setPublications] = useState<Publication[]>([]);
  const [activePublicationId, setActivePublicationId] = useState<string | null>(
    null,
  );
  const [lastError, setLastError] = useState<string | null>(null);
  const pollAttemptsRef = useRef(0);
  const { latestPublication } = options;

  const applyTracking = useCallback(
    async (status: PublicationStatusResponse): Promise<void> => {
      const record = await getLocalDraft(status.publication.draftId);
      if (record) {
        await putLocalDraft(applyPublicationTracking(record, status));
      }
    },
    [],
  );

  const refreshPublications = useCallback(async (): Promise<Publication[]> => {
    if (!draftId) return [];
    const response = await api.listPublications(draftId);
    setPublications(response.publications);

    const latest = latestOf(response.publications);
    if (latest) {
      const record = await getLocalDraft(draftId);
      if (record) {
        await putLocalDraft(applyPublicationSummary(record, toSummary(latest)));
      }
      setActivePublicationId((current) => current ?? latest.id);
    }

    return response.publications;
  }, [draftId]);

  const fetchStatus = useCallback(
    async (
      publicationId: string,
    ): Promise<PublicationStatusResponse | null> => {
      try {
        const status = await api.getPublication(publicationId);
        setTracking(status);
        await applyTracking(status);
        setLastError(null);
        return status;
      } catch (error) {
        setLastError(describeApiError(error));
        return null;
      }
    },
    [applyTracking],
  );

  // Load the publication history when the draft changes.
  useEffect(() => {
    setIntent(null);
    setIntentError(null);
    setTracking(null);
    setPublications([]);
    setActivePublicationId(null);
    setLastError(null);
    pollAttemptsRef.current = 0;

    if (!draftId) return;

    let disposed = false;
    void (async () => {
      try {
        const list = await refreshPublications();
        if (disposed) return;
        const latest = latestOf(list);
        if (latest) await fetchStatus(latest.id);
      } catch (error) {
        if (!disposed) setLastError(describeApiError(error));
      }
    })();

    return () => {
      disposed = true;
    };
  }, [draftId, fetchStatus, refreshPublications]);

  // Poll while the publication is still being processed. Polling stops on any
  // terminal stage and never retries a failed publication automatically.
  useEffect(() => {
    if (!activePublicationId) return;
    const stage = tracking?.publication.status ?? null;
    if (!stage) return;
    if (isTerminalStage(stage)) return;
    if (!isInFlightStage(stage) && stage !== "private") return;

    pollAttemptsRef.current += 1;
    if (pollAttemptsRef.current > MAX_POLL_ATTEMPTS) {
      setLastError(
        "公開処理の状態確認がタイムアウトしました。手動で再読み込みしてください。",
      );
      return;
    }

    const timer = setTimeout(() => {
      void (async () => {
        const status = await fetchStatus(activePublicationId);
        if (status && isTerminalStage(status.publication.status)) {
          void refreshPublications();
        }
      })();
    }, PUBLICATION_POLL_INTERVAL_MS);

    return () => clearTimeout(timer);
  }, [activePublicationId, tracking, fetchStatus, refreshPublications]);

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
            ? (latestPublication?.id ?? undefined)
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
    [draftId, latestPublication],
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
      setActivePublicationId(response.publication.id);
      pollAttemptsRef.current = 0;
      await refreshPublications();
      await fetchStatus(response.publication.id);
    } catch (error) {
      setIntentError(describeApiError(error));
    } finally {
      setConfirming(false);
    }
  }, [intent, refreshPublications, fetchStatus]);

  const dismissIntent = useCallback(() => {
    setIntent(null);
    setIntentError(null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    await refreshPublications();
    if (activePublicationId) await fetchStatus(activePublicationId);
  }, [activePublicationId, fetchStatus, refreshPublications]);

  const retry = useCallback(
    async (publicationId: string): Promise<void> => {
      setLastError(null);
      try {
        await api.retryPublication(publicationId);
        setActivePublicationId(publicationId);
        pollAttemptsRef.current = 0;
        await refreshPublications();
        await fetchStatus(publicationId);
      } catch (error) {
        setLastError(describeApiError(error));
      }
    },
    [fetchStatus, refreshPublications],
  );

  const cancel = useCallback(
    async (publicationId: string): Promise<void> => {
      setLastError(null);
      try {
        await api.cancelPublication(publicationId);
        await refreshPublications();
        await fetchStatus(publicationId);
      } catch (error) {
        setLastError(describeApiError(error));
      }
    },
    [fetchStatus, refreshPublications],
  );

  const busy = preparingAction !== null || confirming;

  return {
    intent,
    intentError,
    preparingAction,
    confirming,
    tracking,
    publications,
    activePublicationId,
    lastError,
    busy,
    startIntent,
    confirmIntent,
    dismissIntent,
    refresh,
    retry,
    cancel,
  };
};
