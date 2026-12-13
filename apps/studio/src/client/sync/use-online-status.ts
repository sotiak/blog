import { useEffect, useState } from "react";
import { isOnline } from "./sync-service";

/** Tracks browser connectivity for UI gating (spec §8.6). */
export const useOnlineStatus = (): boolean => {
  const [online, setOnline] = useState<boolean>(() => isOnline());

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return online;
};
