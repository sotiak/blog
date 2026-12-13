import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SerializedFrontmatter } from "../../../shared/contracts";
import { roundTripMarkdown } from "../../editor/extensions";
import {
  evaluateMarkdownSafety,
  type MarkdownSafety,
} from "../../editor/markdown-guard";
import { addLocalAsset, listLocalAssets } from "../../storage/asset-repository";
import {
  contentFromLocalDraft,
  draftContentsEqual,
  type ConflictRecord,
  type LocalAsset,
  type LocalDraft,
} from "../../storage/draft-model";
import {
  adoptServerVersion,
  getConflict,
  getLocalDraft,
  prepareLocalRetry,
  saveLocalContent,
} from "../../storage/draft-repository";
import { describeApiError } from "../../sync/api-errors";
import { uploadLocalAsset } from "../../sync/asset-sync";
import {
  loadDraftContent,
  syncDraft,
  type SyncOutcome,
} from "../../sync/sync-service";
import { ensureUniqueFilename, validateImageFile } from "../assets/image-files";
import {
  createSessionFromRecord,
  getPendingAutosave,
  reduceDraftSession,
  type DraftSession,
  type EditorMode,
} from "./draft-session";

/** Delay before the editing buffer is written to IndexedDB. */
const AUTOSAVE_DELAY_MS = 600;

/** Delay before a locally saved draft is synced to D1. */
const SYNC_DELAY_MS = 1_600;

export type ToastMessage = {
  tone: "info" | "success" | "warning" | "danger";
  message: string;
};

export type ImageInsertResult =
  | { ok: true; filename: string; objectUrl: string }
  | { ok: false; message: string };

export type DraftSessionLoadState = "loading" | "ready" | "error";

/**
 * Owns the editing session for one draft: loading, autosave, sync triggers,
 * conflict resolution and image uploads.
 *
 * Loading a draft only reads IndexedDB/the API. Content is written back by
 * `saveLocalContent` exclusively from the autosave effect, which is driven by
 * explicit user edits.
 */
export const useDraftSession = (
  draftId: string | null,
  options: { reloadToken?: number } = {},
) => {
  const reloadToken = options.reloadToken ?? 0;
  const [session, setSession] = useState<DraftSession | null>(null);
  const [loadState, setLoadState] = useState<DraftSessionLoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [syncing, setSyncing] = useState(false);

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const record = useLiveQuery(
    () => (draftId ? getLocalDraft(draftId) : Promise.resolve(undefined)),
    [draftId],
  );
  const conflict = useLiveQuery(
    () => (draftId ? getConflict(draftId) : Promise.resolve(undefined)),
    [draftId],
  ) as ConflictRecord | undefined;
  const assets = useLiveQuery(
    () => (draftId ? listLocalAssets(draftId) : Promise.resolve([])),
    [draftId],
    [] as LocalAsset[],
  );

  const [imageUrls, setImageUrls] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );

  useEffect(() => {
    const urls = new Map<string, string>();
    for (const asset of assets) {
      if (!asset.hasLocalBytes || asset.blob.size === 0) continue;
      urls.set(asset.filename, URL.createObjectURL(asset.blob));
    }

    setImageUrls(urls);
    return () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
    };
  }, [assets]);

  useEffect(
    () => () => {
      for (const url of objectUrlsRef.current) URL.revokeObjectURL(url);
      objectUrlsRef.current = [];
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    },
    [],
  );

  const evaluateSafety = useCallback(
    (markdown: string): MarkdownSafety =>
      evaluateMarkdownSafety(markdown, { roundTripMarkdown }),
    [],
  );

  const reloadFromRecord = useCallback(
    (loaded: LocalDraft) => {
      const safety = evaluateSafety(loaded.markdown);
      setSession(createSessionFromRecord(loaded, safety));
    },
    [evaluateSafety],
  );

  // Initial load: read-only, never writes.
  useEffect(() => {
    if (!draftId) {
      setSession(null);
      setLoadState("loading");
      setLoadError(null);
      return;
    }

    let disposed = false;
    setSession(null);
    setLoadState("loading");
    setLoadError(null);

    void (async () => {
      const result = await loadDraftContent(draftId);
      if (disposed) return;

      if (!result.ok) {
        setLoadState("error");
        setLoadError(result.message);
        return;
      }

      const loaded = await getLocalDraft(draftId);
      if (disposed) return;
      if (!loaded) {
        setLoadState("error");
        setLoadError("下書きが見つかりませんでした。");
        return;
      }

      reloadFromRecord(loaded);
      setLoadState("ready");
    })();

    return () => {
      disposed = true;
    };
  }, [draftId, reloadFromRecord, reloadToken]);

  const flushLocalSave = useCallback(async (): Promise<void> => {
    if (!draftId || !session) return;
    const pending = getPendingAutosave(session);
    if (!pending) return;

    await saveLocalContent(draftId, pending);
    setSession((current) =>
      current && draftContentsEqual(current.content, pending)
        ? reduceDraftSession(current, { type: "mark-saved", content: pending })
        : current,
    );
  }, [draftId, session]);

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    if (!draftId) return;

    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      void syncDraft(draftId);
    }, SYNC_DELAY_MS);
  }, [draftId]);

  // Local autosave: the only path that persists edited content (600ms debounce).
  useEffect(() => {
    if (!draftId || !session) return;

    const pending = getPendingAutosave(session);
    if (!pending) return;

    let disposed = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          await saveLocalContent(draftId, pending);
          if (disposed) return;
          setSession((current) =>
            current && draftContentsEqual(current.content, pending)
              ? reduceDraftSession(current, {
                  type: "mark-saved",
                  content: pending,
                })
              : current,
          );
          scheduleSync();
        } catch (error) {
          if (disposed) return;
          setToast({
            tone: "danger",
            message: `端末への保存に失敗しました: ${describeApiError(error)}`,
          });
        }
      })();
    }, AUTOSAVE_DELAY_MS);

    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [draftId, session, scheduleSync]);

  // External refresh: another device synced a newer revision. Rebase only when
  // this session has no edits, so local work is never discarded.
  useEffect(() => {
    if (!draftId || !record || !session || loadState !== "ready") return;
    if (session.editCount > 0) return;

    if (!record.contentLoaded) {
      void loadDraftContent(draftId);
      return;
    }

    const recordContent = contentFromLocalDraft(record);
    if (draftContentsEqual(recordContent, session.content)) return;
    if (record.syncStatus === "conflict") return;

    setSession((current) =>
      current && current.editCount === 0
        ? reduceDraftSession(current, {
            type: "reload",
            content: recordContent,
            safety: evaluateSafety(recordContent.markdown),
          })
        : current,
    );
  }, [draftId, record, session, loadState, evaluateSafety]);

  const updateMarkdown = useCallback((markdown: string) => {
    setSession((current) =>
      current
        ? reduceDraftSession(current, { type: "edit-markdown", markdown })
        : current,
    );
  }, []);

  const updateFrontmatter = useCallback(
    (frontmatter: SerializedFrontmatter) => {
      setSession((current) =>
        current
          ? reduceDraftSession(current, {
              type: "edit-frontmatter",
              frontmatter,
            })
          : current,
      );
    },
    [],
  );

  const switchMode = useCallback(
    (mode: EditorMode) => {
      setSession((current) => {
        if (!current) return current;
        if (mode === "source") {
          return reduceDraftSession(current, {
            type: "switch-mode",
            mode: "source",
          });
        }

        const safety = evaluateSafety(current.content.markdown);
        if (!safety.canUseRichEditor) {
          setToast({
            tone: "warning",
            message:
              "リッチテキストでは表現できない Markdown のため、ソース編集モードを継続します。",
          });
          return reduceDraftSession(current, { type: "force-source", safety });
        }

        return reduceDraftSession(current, {
          type: "switch-mode",
          mode: "rich",
          safety,
        });
      });
    },
    [evaluateSafety],
  );

  const syncNow = useCallback(async (): Promise<SyncOutcome | null> => {
    if (!draftId) return null;
    setSyncing(true);
    try {
      await flushLocalSave();
      const outcome = await syncDraft(draftId);
      if (outcome.status === "conflict") {
        setToast({
          tone: "warning",
          message: "別の端末で更新されたため、競合を解決してください。",
        });
      } else if (outcome.status === "offline") {
        setToast({
          tone: "warning",
          message: "オフラインです。変更は端末に保存されています。",
        });
      } else if (outcome.status === "error") {
        setToast({
          tone: "danger",
          message: `同期に失敗しました: ${outcome.message}`,
        });
      }
      return outcome;
    } finally {
      setSyncing(false);
    }
  }, [draftId, flushLocalSave]);

  const uploadImage = useCallback(
    async (file: File): Promise<ImageInsertResult> => {
      if (!draftId)
        return { ok: false, message: "下書きが選択されていません。" };

      const validation = validateImageFile({
        name: file.name,
        type: file.type,
        size: file.size,
      });
      if (!validation.ok) return { ok: false, message: validation.message };

      const filename = ensureUniqueFilename(
        validation.filename,
        assets.map((asset) => asset.filename),
      );
      const objectUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(objectUrl);

      const localAsset = await addLocalAsset({
        draftId,
        filename,
        contentType: validation.contentType,
        size: validation.size,
        blob: file,
      });

      void uploadLocalAsset(localAsset).then((result) => {
        if (!result.ok) {
          setToast({
            tone: "warning",
            message: `画像「${filename}」のアップロードに失敗しました。同期時に再試行します。`,
          });
        }
      });

      return { ok: true, filename, objectUrl };
    },
    [assets, draftId],
  );

  const resolveConflict = useCallback(
    async (resolution: "server" | "local" | "manual") => {
      if (!draftId) return;

      if (resolution === "server") {
        const adopted = await adoptServerVersion(draftId);
        if (adopted) reloadFromRecord(adopted);
        setToast({ tone: "success", message: "サーバーの版を採用しました。" });
        return;
      }

      await flushLocalSave();
      await prepareLocalRetry(draftId);

      if (resolution === "local") {
        await syncNow();
        return;
      }

      setSession((current) =>
        current
          ? reduceDraftSession(current, { type: "switch-mode", mode: "source" })
          : current,
      );
      setToast({
        tone: "info",
        message: "ソース編集モードで内容を修正し、同期を再試行してください。",
      });
    },
    [draftId, flushLocalSave, reloadFromRecord, syncNow],
  );

  const displayRecord = record ?? null;
  const saveState: "loading" | "dirty" | "syncing" | LocalDraft["syncStatus"] =
    loadState === "loading"
      ? "loading"
      : syncing || displayRecord?.syncStatus === "syncing"
        ? "syncing"
        : session && getPendingAutosave(session)
          ? "dirty"
          : (displayRecord?.syncStatus ?? "saved_locally");

  return {
    record: displayRecord,
    session,
    loadState,
    loadError,
    conflict,
    assets,
    imageUrls,
    toast,
    clearToast: () => setToast(null),
    showToast: (message: ToastMessage) => setToast(message),
    saveState,
    updateMarkdown,
    updateFrontmatter,
    switchMode,
    flushLocalSave,
    syncNow,
    uploadImage,
    resolveConflict,
  };
};

export type DraftSessionController = ReturnType<typeof useDraftSession>;
