import { renderUnifiedDiff } from "../../../shared/diff";
import { DiffView } from "../../components/DiffView";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import type { ConflictRecord } from "../../storage/draft-model";

/**
 * Manual conflict resolution (spec §12, ADR 0014).
 *
 * Both versions are kept; nothing is merged automatically. The user explicitly
 * picks the server version, retries the local version, or edits the body in
 * source mode first.
 */
export type ConflictDialogProps = {
  conflict: ConflictRecord | undefined;
  busy: boolean;
  onResolve: (resolution: "server" | "local" | "manual") => void;
  onDismiss: () => void;
};

export const ConflictDialog = ({
  conflict,
  busy,
  onResolve,
  onDismiss,
}: ConflictDialogProps) => {
  const unified = conflict
    ? renderUnifiedDiff(conflict.server.markdown, conflict.localMarkdown, {
        fileLabel: "index.md",
      })
    : "";

  return (
    <Dialog
      open={conflict !== undefined}
      title="同期の競合"
      description="別の端末で更新されたため、この下書きは自動同期できませんでした。どちらの版を残すか選択してください。"
      onClose={onDismiss}
      width="lg"
      preventEscape={busy}
      footer={
        <>
          <Button
            size="sm"
            variant="secondary"
            onClick={onDismiss}
            isDisabled={busy}
          >
            後で解決
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onResolve("server")}
            isDisabled={busy}
          >
            サーバーの版を採用
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onResolve("manual")}
            isDisabled={busy}
          >
            ソースで手動編集
          </Button>
          <Button
            size="sm"
            variant="default"
            onClick={() => onResolve("local")}
            isDisabled={busy}
          >
            ローカルの版で再同期
          </Button>
        </>
      }
    >
      {conflict ? (
        <div className="flex flex-col gap-3">
          <p className="text-muted text-xs">
            サーバーのリビジョン: {conflict.server.revision}（検出:{" "}
            {new Date(conflict.detectedAt).toLocaleString("ja-JP")}）
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <section aria-label="サーバーの版">
              <h3 className="mb-1 text-xs font-semibold">サーバーの版</h3>
              <pre className="border-border bg-surface-secondary max-h-64 overflow-auto rounded-lg border p-3 text-xs">
                {conflict.server.markdown}
              </pre>
            </section>
            <section aria-label="ローカルの版">
              <h3 className="mb-1 text-xs font-semibold">ローカルの版</h3>
              <pre className="border-border bg-surface-secondary max-h-64 overflow-auto rounded-lg border p-3 text-xs">
                {conflict.localMarkdown}
              </pre>
            </section>
          </div>
          <section aria-label="差分">
            <h3 className="mb-1 text-xs font-semibold">
              差分（サーバー → ローカル）
            </h3>
            <DiffView unified={unified} />
          </section>
        </div>
      ) : null}
    </Dialog>
  );
};
