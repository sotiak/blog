import { useCallback, useEffect, useState } from "react";

/**
 * Lightweight hash router for Studio.
 *
 * `#/` is the draft list (home) and `#/drafts/<id>` is the editor. The hash is
 * the only navigation state, so reloads and browser back/forward restore the
 * view without any extra persistence.
 */

export type StudioRoute =
  { name: "home" } | { name: "editor"; draftId: string };

/** Parses a location hash into a route. Unknown hashes fall back to home. */
export const parseStudioRoute = (hash: string): StudioRoute => {
  const match = /^#\/drafts\/([^/?#]+)/.exec(hash);
  if (!match?.[1]) return { name: "home" };

  try {
    return { name: "editor", draftId: decodeURIComponent(match[1]) };
  } catch {
    return { name: "home" };
  }
};

/** Returns the hash for a route. */
export const routeToHash = (route: StudioRoute): string =>
  route.name === "home"
    ? "#/"
    : `#/drafts/${encodeURIComponent(route.draftId)}`;

/** Tracks the current hash route and returns a navigation helper. */
export const useHashRoute = (): {
  route: StudioRoute;
  navigate: (route: StudioRoute) => void;
} => {
  const [route, setRoute] = useState<StudioRoute>(() =>
    parseStudioRoute(window.location.hash),
  );

  useEffect(() => {
    const syncFromHash = () => setRoute(parseStudioRoute(window.location.hash));

    window.addEventListener("hashchange", syncFromHash);
    window.addEventListener("popstate", syncFromHash);
    return () => {
      window.removeEventListener("hashchange", syncFromHash);
      window.removeEventListener("popstate", syncFromHash);
    };
  }, []);

  const navigate = useCallback((next: StudioRoute) => {
    const hash = routeToHash(next);
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    }
    setRoute(next);
  }, []);

  return { route, navigate };
};
