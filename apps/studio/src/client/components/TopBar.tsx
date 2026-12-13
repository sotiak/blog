import { RefreshCw, Type } from "lucide-react";
import type { ReactNode } from "react";
import type { SyncStatus } from "../../shared/contracts";
import { syncStatusLabels } from "../../shared/contracts";
import { SyncStatusBadge } from "./Status";
import { Breadcrumbs, Chip, Tooltip } from "./ui";
import { Button } from "./ui/button";

/** The save state shown in the header. */
export type SaveState = "idle" | "loading" | "dirty" | "syncing" | SyncStatus;

const saveStateLabels: Readonly<Record<SaveState, string>> = {
  idle: "未選択",
  loading: "読み込み中",
  dirty: "保存中…",
  syncing: "同期中",
  saved_locally: syncStatusLabels.saved_locally,
  synced: syncStatusLabels.synced,
  offline: syncStatusLabels.offline,
  conflict: syncStatusLabels.conflict,
  error: syncStatusLabels.error,
};

/** Badge for the current save state (kept queryable via `data-sync-status`). */
export const SaveStateBadge = ({ state }: { state: SaveState }) => {
  if (state === "idle" || state === "loading" || state === "dirty") {
    return (
      <Chip size="sm" variant="soft" color="default" data-sync-status={state}>
        {saveStateLabels[state]}
      </Chip>
    );
  }

  return <SyncStatusBadge status={state} />;
};

export type TopBarProps = {
  title: string;
  saveState: SaveState;
  online: boolean;
  mode: "rich" | "source";
  syncing: boolean;
  onSync: () => void;
  onToggleMode: () => void;
  /** Header Git actions (desktop editor view). */
  publishActions?: ReactNode;
};

/**
 * Minimal top bar with the working breadcrumb navigation.
 *
 * The properties/metadata entry point is now the floating action button in the
 * editor, so the header keeps only navigation and editor state controls.
 */
export const TopBar = ({
  title,
  saveState,
  online,
  mode,
  syncing,
  onSync,
  onToggleMode,
  publishActions,
}: TopBarProps) => {
  return (
    <header className="top-bar flex min-h-12 flex-none items-center gap-2 px-4">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <nav aria-label="パンくず" className="min-w-0">
          <Breadcrumbs className="min-w-0">
            <Breadcrumbs.Item href="#/">Overview</Breadcrumbs.Item>
            <Breadcrumbs.Item aria-current="page">
              <span className="block max-w-40 truncate font-medium sm:max-w-64">
                {title.length > 0 ? title : "（無題）"}
              </span>
            </Breadcrumbs.Item>
          </Breadcrumbs>
        </nav>
      </div>

      <div className="flex items-center gap-1">
        <span className="hidden sm:inline-flex">
          <SaveStateBadge state={saveState} />
        </span>
        <Tooltip delay={200}>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="同期"
            isDisabled={!online || syncing}
            onClick={onSync}
          >
            <RefreshCw className="size-4" />
          </Button>
          <Tooltip.Content>同期 (⌘S)</Tooltip.Content>
        </Tooltip>
        <Tooltip delay={300}>
          <Button
            size="sm"
            variant="ghost"
            aria-label={mode === "rich" ? "ソース" : "リッチ"}
            onClick={onToggleMode}
            className="gap-1 px-2"
          >
            <Type className="size-4" />
            <span className="hidden sm:inline">
              {mode === "rich" ? "ソース" : "リッチ"}
            </span>
          </Button>
          <Tooltip.Content shortcut="⌘⇧S">
            {mode === "rich"
              ? "Markdown ソースに切り替え"
              : "リッチテキストに切り替え"}
          </Tooltip.Content>
        </Tooltip>
        {publishActions}
      </div>
    </header>
  );
};
