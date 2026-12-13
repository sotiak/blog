import { useEffect } from "react";

/**
 * Sync triggers that are not tied to a specific draft (spec §12, ADR 0014).
 *
 * Application start, reconnect and returning to the foreground refresh the
 * draft list and flush pending local changes. Publication actions are never
 * resumed automatically: they require an explicit confirmation after
 * reconnecting (spec §8.6).
 */
export type SyncLifecycleOptions = {
  /** Called after a background refresh, e.g. to reload the open draft. */
  onRefresh?: () => void;
};

type SyncRunner = () => Promise<void>;

export const useSyncLifecycle = (
  runFullSync: SyncRunner,
  options: SyncLifecycleOptions = {},
): void => {
  const { onRefresh } = options;

  useEffect(() => {
    void runFullSync().then(() => onRefresh?.());
  }, [runFullSync, onRefresh]);

  useEffect(() => {
    const handleOnline = () => {
      void runFullSync().then(() => onRefresh?.());
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void runFullSync().then(() => onRefresh?.());
      }
    };

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [runFullSync, onRefresh]);
};
