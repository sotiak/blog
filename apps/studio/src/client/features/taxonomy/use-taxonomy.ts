import { useEffect, useState } from "react";
import type { TaxonomySuggestion } from "../../../shared/contracts";
import { api } from "../../api";
import { describeApiError } from "../../sync/api-errors";

/**
 * Taxonomy suggestions for categories and tags.
 *
 * Values are collected from published posts and local drafts by the server.
 * Suggestions are best-effort: a failed request degrades to an empty list so
 * free-text editing is never blocked. A module-level cache avoids refetching on
 * every form mount.
 */

const CACHE_TTL_MS = 30_000;

export type TaxonomySuggestions = {
  categories: TaxonomySuggestion[];
  tags: TaxonomySuggestion[];
};

export type TaxonomyState = TaxonomySuggestions & {
  loading: boolean;
  error: string | null;
};

const emptySuggestions = (): TaxonomySuggestions => ({
  categories: [],
  tags: [],
});

let cache: { data: TaxonomySuggestions; fetchedAt: number } | null = null;
let inflight: Promise<TaxonomySuggestions> | null = null;

const loadTaxonomy = async (): Promise<TaxonomySuggestions> => {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.data;
  }

  inflight ??= api
    .getTaxonomy()
    .then((response) => {
      const data: TaxonomySuggestions = {
        categories: response.categories,
        tags: response.tags,
      };
      cache = { data, fetchedAt: Date.now() };
      return data;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
};

/** Clears the module cache. Exposed for tests and future cache invalidation. */
export const clearTaxonomyCache = (): void => {
  cache = null;
  inflight = null;
};

/** Fetches category/tag suggestions, degrading to an empty list on failure. */
export const useTaxonomy = (): TaxonomyState => {
  const [state, setState] = useState<TaxonomyState>(() => ({
    ...(cache?.data ?? emptySuggestions()),
    loading: cache === null,
    error: null,
  }));

  useEffect(() => {
    let disposed = false;

    void loadTaxonomy()
      .then((data) => {
        if (disposed) return;
        setState({ ...data, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        setState({
          ...emptySuggestions(),
          loading: false,
          error: describeApiError(error),
        });
      });

    return () => {
      disposed = true;
    };
  }, []);

  return state;
};
