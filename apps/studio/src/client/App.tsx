import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { Dialog } from "./components/Dialog";
import { PropertiesFab } from "./components/PropertiesFab";
import { Spinner } from "./components/Status";
import type { SaveState } from "./components/TopBar";
import { TopBar } from "./components/TopBar";
import { Alert, CloseButton } from "./components/ui";
import { Button } from "./components/ui/button";
import { ConflictDialog } from "./features/conflict/ConflictDialog";
import { DraftHeader } from "./features/editor/DraftHeader";
import { EditorPane } from "./features/editor/EditorPane";
import { useDraftSession } from "./features/editor/use-draft-session";
import { HomePage } from "./features/home/HomePage";
import { HeaderPublishActions } from "./features/publishing/HeaderPublishActions";
import { PublishIntentDialog } from "./features/publishing/PublishIntentDialog";
import { usePublication } from "./features/publishing/use-publication";
import { PropertyZone } from "./features/workspace/PropertyZone";
import { useHashRoute } from "./navigation/use-hash-route";
import type { LocalDraft } from "./storage/draft-model";
import {
  deleteLocalDraft,
  listLocalDrafts,
  storeCreatedDraft,
} from "./storage/draft-repository";
import { describeApiError } from "./sync/api-errors";
import { refreshDraftList, syncAllPendingDrafts } from "./sync/sync-service";
import { useOnlineStatus } from "./sync/use-online-status";
import { useSyncLifecycle } from "./sync/use-sync-lifecycle";

/** Toast message shown after failures or notable state changes. */
type Toast = {
  tone: "info" | "success" | "warning" | "danger";
  message: string;
};

const toastStatus: Readonly<
  Record<Toast["tone"], "accent" | "success" | "warning" | "danger">
> = {
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "danger",
};

/**
 * Studio application shell.
 *
 * Navigation is hash based: `#/` is the draft list and `#/drafts/<id>` is the
 * editor. The home screen replaces the old sidebar; the breadcrumb links are the
 * primary way back to the list.
 */
export const App = () => {
  const { route, navigate } = useHashRoute();
  const [reloadToken, setReloadToken] = useState(0);
  const [metadataOpen, setMetadataOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [syncAllBusy, setSyncAllBusy] = useState(false);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [creatingDraft, setCreatingDraft] = useState(false);

  const localDrafts = useLiveQuery(() => listLocalDrafts(), []);
  const drafts = useMemo<LocalDraft[]>(() => localDrafts ?? [], [localDrafts]);
  const online = useOnlineStatus();

  const editorDraftId = route.name === "editor" ? route.draftId : null;
  const controller = useDraftSession(editorDraftId, { reloadToken });
  const publication = usePublication(editorDraftId, {
    latestPublication: controller.record?.latestPublication ?? null,
  });

  const runFullSync = useCallback(async () => {
    setSyncAllBusy(true);
    try {
      const refresh = await refreshDraftList();
      if (refresh.status === "error") {
        setToast({
          tone: "danger",
          message: `記事一覧の取得に失敗しました: ${refresh.message}`,
        });
      } else if (refresh.status === "offline") {
        setToast({
          tone: "warning",
          message: "オフラインです。端末に保存済みの下書きを表示しています。",
        });
      }

      await syncAllPendingDrafts();
    } finally {
      setSyncAllBusy(false);
    }
  }, []);

  useSyncLifecycle(runFullSync);

  // Unknown or deleted draft ids fall back to the list with an explanation.
  useEffect(() => {
    if (route.name !== "editor") return;
    if (controller.loadState !== "error") return;

    setToast({
      tone: "warning",
      message: "記事が見つかりませんでした。Overview に戻ります。",
    });
    navigate({ name: "home" });
  }, [route, controller.loadState, navigate]);

  useEffect(() => {
    setConflictDismissed(false);
  }, [controller.conflict?.server.revision, controller.record?.id]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!controller.toast) return;
    setToast(controller.toast);
    controller.clearToast();
  }, [controller.toast]);

  // Publication errors now surface outside the removed metadata dialog.
  useEffect(() => {
    if (!publication.intentError) return;
    setToast({ tone: "danger", message: publication.intentError });
  }, [publication.intentError]);

  const openDraft = useCallback(
    (draftId: string) => {
      navigate({ name: "editor", draftId });
    },
    [navigate],
  );

  const createQuickDraft = useCallback(async () => {
    if (creatingDraft) return;
    setCreatingDraft(true);
    try {
      const response = await api.createDraft({
        title: "無題",
        slug: `draft-${Date.now().toString(36)}`,
        description: "",
        categories: ["tech"],
        tags: [],
        markdown: "",
      });
      await storeCreatedDraft(response.draft);
      navigate({ name: "editor", draftId: response.draft.id });
    } catch (error) {
      setToast({ tone: "danger", message: describeApiError(error) });
    } finally {
      setCreatingDraft(false);
    }
  }, [creatingDraft, navigate]);

  const session = controller.session;
  const record = controller.record;
  const frontmatter =
    session?.content.frontmatter ?? record?.frontmatter ?? null;
  const title = frontmatter?.title ?? "";
  const saveState: SaveState =
    route.name === "editor" ? controller.saveState : "idle";
  const syncing = syncAllBusy || saveState === "syncing";

  const toggleMode = useCallback(() => {
    if (!session) return;
    controller.switchMode(session.mode === "rich" ? "source" : "rich");
  }, [controller, session]);

  // Global shortcuts: Cmd/Ctrl+S syncs (never GitHub) and Shift+S toggles the
  // editing mode. IME composition is ignored so Japanese input is never
  // interrupted.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (!event.metaKey && !event.ctrlKey) return;
      if (event.key.toLowerCase() !== "s") return;

      event.preventDefault();
      if (event.shiftKey) {
        toggleMode();
      } else if (route.name === "editor") {
        void controller.syncNow();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [controller, route.name, toggleMode]);

  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      if (!frontmatter) return;
      controller.updateFrontmatter({ ...frontmatter, title: nextTitle });
    },
    [controller, frontmatter],
  );

  const resolveConflict = useCallback(
    async (resolution: "server" | "local" | "manual") => {
      await controller.resolveConflict(resolution);
      setConflictDismissed(true);
    },
    [controller],
  );

  const confirmDelete = useCallback(async () => {
    if (!record) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api.deleteDraft(record.id);
      await deleteLocalDraft(record.id);
      setDeleteOpen(false);
      setMetadataOpen(false);
      navigate({ name: "home" });
      setToast({ tone: "success", message: "記事を削除しました。" });
    } catch (error) {
      setDeleteError(describeApiError(error));
    } finally {
      setDeleteBusy(false);
    }
  }, [navigate, record]);

  const propertyZone =
    record && frontmatter ? (
      <PropertyZone
        record={record}
        frontmatter={frontmatter}
        assets={controller.assets}
        online={online}
        onChange={controller.updateFrontmatter}
        onDelete={() => {
          setDeleteError(null);
          setDeleteOpen(true);
        }}
      />
    ) : (
      <p className="text-muted text-sm">下書きを選択してください。</p>
    );

  return (
    <div className="bg-background flex h-dvh flex-col overflow-hidden">
      <a className="skip-link" href="#studio-editor-main">
        本文へスキップ
      </a>

      {route.name === "editor" ? (
        <TopBar
          title={title}
          saveState={saveState}
          online={online}
          mode={session?.mode ?? "rich"}
          syncing={syncing}
          onSync={() => void controller.syncNow()}
          onToggleMode={toggleMode}
          publishActions={
            record ? (
              <HeaderPublishActions
                record={record}
                online={online}
                controller={publication}
              />
            ) : null
          }
        />
      ) : null}

      {!online ? (
        <Alert
          status="warning"
          className="flex-none rounded-none py-1.5 text-sm"
        >
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              オフラインです。変更は端末に保存され、公開操作は無効になります。
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {route.name === "home" ? (
        <HomePage
          drafts={drafts}
          online={online}
          creating={creatingDraft}
          onOpenDraft={openDraft}
          onCreate={() => void createQuickDraft()}
        />
      ) : (
        <div className="flex min-h-0 flex-1 justify-center">
          <div className="flex min-h-0 w-full max-w-[933px] justify-center gap-12">
            <main
              id="studio-editor-main"
              className="min-h-0 w-full max-w-[605px] min-w-0 shrink-0 overflow-y-auto xl:w-[605px]"
              tabIndex={-1}
            >
              {controller.loadState === "loading" ? (
                <div className="text-muted flex h-full items-center justify-center gap-3 text-sm">
                  <Spinner label="下書きを読み込み中" />
                  下書きを読み込んでいます…
                </div>
              ) : controller.loadState === "error" ? (
                <div
                  className="bg-surface shadow-surface mx-auto mt-16 max-w-md rounded-lg p-6 text-center"
                  role="alert"
                >
                  <h2 className="text-base font-semibold">
                    下書きを読み込めませんでした
                  </h2>
                  <p className="text-muted mt-1 text-sm">
                    {controller.loadError}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-4"
                    onClick={() => setReloadToken((token) => token + 1)}
                  >
                    再読み込み
                  </Button>
                </div>
              ) : record && session && frontmatter ? (
                <div className="w-full px-6 py-20 pb-32 sm:px-0">
                  <DraftHeader
                    title={title}
                    onTitleChange={handleTitleChange}
                  />
                  <EditorPane
                    session={session}
                    imageUrls={controller.imageUrls}
                    onMarkdownChange={controller.updateMarkdown}
                    onUploadImage={controller.uploadImage}
                    onUploadError={(message) =>
                      setToast({ tone: "danger", message })
                    }
                  />
                </div>
              ) : null}
            </main>
            {record && session && frontmatter ? (
              <aside
                className="hidden w-70 shrink-0 overflow-y-auto py-20 pr-6 xl:block"
                aria-label="プロパティ"
              >
                {propertyZone}
              </aside>
            ) : null}
          </div>
        </div>
      )}

      {route.name === "editor" ? (
        <div className="xl:hidden">
          <PropertiesFab onClick={() => setMetadataOpen(true)} />
        </div>
      ) : null}

      <Dialog
        open={metadataOpen}
        title="プロパティ"
        onClose={() => setMetadataOpen(false)}
        width="md"
        footer={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setMetadataOpen(false)}
          >
            完了
          </Button>
        }
      >
        {propertyZone}
      </Dialog>

      <Dialog
        open={deleteOpen}
        title="記事を削除"
        onClose={() => {
          if (!deleteBusy) setDeleteOpen(false);
        }}
        preventEscape={deleteBusy}
        width="sm"
        footer={
          <>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={deleteBusy}
              onClick={() => setDeleteOpen(false)}
            >
              キャンセル
            </Button>
            <Button
              size="sm"
              variant="destructive"
              isDisabled={deleteBusy}
              onClick={() => void confirmDelete()}
            >
              {deleteBusy ? "削除中…" : "削除"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 text-sm">
          <p>
            「{title.length > 0 ? title : "無題"}
            」を削除します。この操作は取り消せません。
          </p>
          <p className="text-muted text-xs">
            下書きとサーバー上のデータを削除します。GitHub
            に公開済みの記事は削除されません。
          </p>
          {deleteError ? (
            <p className="text-danger text-xs" role="alert">
              {deleteError}
            </p>
          ) : null}
        </div>
      </Dialog>

      <ConflictDialog
        conflict={conflictDismissed ? undefined : controller.conflict}
        busy={false}
        onResolve={(resolution) => void resolveConflict(resolution)}
        onDismiss={() => setConflictDismissed(true)}
      />

      <PublishIntentDialog
        intent={publication.intent}
        title={title}
        slug={record?.slug ?? ""}
        confirming={publication.confirming}
        error={publication.intentError}
        onConfirm={() => void publication.confirmIntent()}
        onClose={publication.dismissIntent}
      />

      {toast ? (
        <div className="fixed right-4 bottom-4 z-50 w-80">
          <Alert
            status={toastStatus[toast.tone]}
            role="status"
            data-tone={toast.tone}
          >
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{toast.message}</Alert.Description>
            </Alert.Content>
            <CloseButton
              aria-label="通知を閉じる"
              onClick={() => setToast(null)}
            />
          </Alert>
        </div>
      ) : null}
    </div>
  );
};
