import { useEffect, useMemo, useState } from "react";
import type { IntentResponse } from "../../../shared/contracts";
import { visibilityLabels } from "../../../shared/contracts";
import { Dialog } from "../../components/Dialog";
import { DiffView } from "../../components/DiffView";
import { Alert, Card, Checkbox, Table } from "../../components/ui";
import { Button } from "../../components/ui/button";
import {
  buildIntentWarnings,
  formatActionLabel,
  formatCommitHeadline,
  formatRemainingDuration,
  getIntentRemainingMs,
  getPlannedPublicUrl,
} from "./publication-view";

/**
 * Publication confirmation dialog (spec §8.2, §8.4, §8.5).
 *
 * Shows every approval target: repository visibility, branches, commit message,
 * changed files, Markdown diff, images, article title, planned public URL,
 * target revision, auto-merge/deploy warning and the intent expiry countdown.
 * The confirm button stays disabled until the user checks the approval box.
 */
export type PublishIntentDialogProps = {
  intent: IntentResponse | null;
  title: string;
  slug: string;
  confirming: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
};

const changeLabels: Readonly<Record<string, string>> = {
  add: "追加",
  modify: "変更",
  delete: "削除",
};

const formatBytes = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const shortHash = (hash: string): string => hash.slice(0, 12);

export const PublishIntentDialog = ({
  intent,
  title,
  slug,
  confirming,
  error,
  onConfirm,
  onClose,
}: PublishIntentDialogProps) => {
  const [approved, setApproved] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setApproved(false);
    setNow(Date.now());
  }, [intent?.intent.id]);

  useEffect(() => {
    if (!intent) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [intent]);

  const preview = intent?.preview ?? null;
  const remainingMs = preview
    ? getIntentRemainingMs(preview.expiresAt, now)
    : 0;
  const expired = preview !== null && remainingMs <= 0;

  const warnings = useMemo(
    () => (preview ? buildIntentWarnings(preview) : []),
    [preview],
  );

  return (
    <Dialog
      open={intent !== null}
      title={
        preview ? `${formatActionLabel(preview.action)} の確認` : "公開の確認"
      }
      description="内容を確認し、承認してから GitHub へ反映します。閉じた場合は何も書き込まれません。"
      onClose={onClose}
      width="lg"
      preventEscape={confirming}
      footer={
        <>
          <Button
            size="sm"
            variant="secondary"
            onClick={onClose}
            isDisabled={confirming}
          >
            キャンセル
          </Button>
          <Button
            size="sm"
            variant="default"
            isDisabled={!approved || expired || confirming}
            onClick={onConfirm}
          >
            {confirming ? "実行中…" : "承認して実行"}
          </Button>
        </>
      }
    >
      {preview ? (
        <div className="flex flex-col gap-4">
          <Card variant="secondary">
            <Card.Content className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-muted text-xs">対象リビジョン</span>
                <strong className="text-sm">{preview.draftRevision}</strong>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted text-xs">Head SHA</span>
                <strong className="font-mono text-sm">
                  {preview.expectedHeadSha
                    ? shortHash(preview.expectedHeadSha)
                    : "—"}
                </strong>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted text-xs">スナップショット</span>
                <strong className="font-mono text-sm">
                  {shortHash(preview.intent.snapshotHash)}
                </strong>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted text-xs">確認の有効期限</span>
                <strong
                  className={`text-sm ${expired ? "text-danger" : ""}`}
                  role="timer"
                  aria-live="polite"
                >
                  {expired ? "期限切れ" : formatRemainingDuration(remainingMs)}
                </strong>
              </div>
            </Card.Content>
          </Card>

          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="公開内容" className="min-w-0">
                <Table.Header>
                  <Table.Column isRowHeader>項目</Table.Column>
                  <Table.Column>値</Table.Column>
                </Table.Header>
                <Table.Body>
                  <Table.Row>
                    <Table.Cell>操作</Table.Cell>
                    <Table.Cell>{formatActionLabel(preview.action)}</Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>対象リポジトリ</Table.Cell>
                    <Table.Cell>
                      {preview.repository}（
                      {preview.visibility === "public"
                        ? "Public"
                        : preview.visibility}
                      ）
                    </Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>対象ブランチ</Table.Cell>
                    <Table.Cell className="break-all">
                      {preview.targetBranch}
                    </Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>ベースブランチ</Table.Cell>
                    <Table.Cell>{preview.baseBranch}</Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>記事タイトル</Table.Cell>
                    <Table.Cell>
                      {title.length > 0 ? title : "（無題）"}
                    </Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>公開予定 URL</Table.Cell>
                    <Table.Cell className="break-all">
                      {getPlannedPublicUrl(slug)}
                    </Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>コミットメッセージ</Table.Cell>
                    <Table.Cell>{formatCommitHeadline(title)}</Table.Cell>
                  </Table.Row>
                  <Table.Row>
                    <Table.Cell>見え方</Table.Cell>
                    <Table.Cell>{visibilityLabels.publishing}</Table.Cell>
                  </Table.Row>
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>

          {warnings.length > 0 ? (
            <div className="flex flex-col gap-1" aria-label="警告">
              {warnings.map((warning) => (
                <Alert
                  key={warning.id}
                  status={warning.tone === "danger" ? "danger" : "warning"}
                  data-tone={warning.tone}
                  className="py-2 text-sm"
                >
                  <Alert.Content>
                    <Alert.Description>{warning.message}</Alert.Description>
                  </Alert.Content>
                </Alert>
              ))}
            </div>
          ) : null}

          <section>
            <h3 className="mb-1 text-xs font-semibold">変更ファイル</h3>
            {preview.files.length === 0 ? (
              <p className="text-muted text-xs">変更ファイルはありません。</p>
            ) : (
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label="変更ファイル" className="min-w-0">
                    <Table.Header>
                      <Table.Column isRowHeader>変更</Table.Column>
                      <Table.Column>パス</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {preview.files.map((file) => (
                        <Table.Row key={file.path}>
                          <Table.Cell>
                            {changeLabels[file.change] ?? file.change}
                          </Table.Cell>
                          <Table.Cell className="font-mono text-xs break-all">
                            {file.path}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            )}
          </section>

          <section>
            <h3 className="mb-1 text-xs font-semibold">追加・変更する画像</h3>
            {preview.images.length === 0 ? (
              <p className="text-muted text-xs">画像の変更はありません。</p>
            ) : (
              <Table>
                <Table.ScrollContainer>
                  <Table.Content
                    aria-label="追加・変更する画像"
                    className="min-w-0"
                  >
                    <Table.Header>
                      <Table.Column isRowHeader>変更</Table.Column>
                      <Table.Column>ファイル</Table.Column>
                      <Table.Column>サイズ</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {preview.images.map((image) => (
                        <Table.Row key={image.filename}>
                          <Table.Cell>
                            {changeLabels[image.change] ?? image.change}
                          </Table.Cell>
                          <Table.Cell className="font-mono text-xs break-all">
                            {image.filename}
                          </Table.Cell>
                          <Table.Cell>{formatBytes(image.size)}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            )}
          </section>

          <section>
            <h3 className="mb-1 text-xs font-semibold">Markdown の差分</h3>
            <DiffView
              unified={preview.markdownDiff.unified}
              additions={preview.markdownDiff.additions}
              deletions={preview.markdownDiff.deletions}
            />
          </section>

          <Checkbox
            isSelected={approved}
            isDisabled={expired || confirming}
            onChange={setApproved}
            className="bg-surface-secondary rounded-lg p-3 text-sm"
          >
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              上記の内容（Public リポジトリへの反映
              {preview.enablesAutoMerge ? "・自動マージ・本番デプロイ" : ""}
              ）を確認し、承認します。
            </Checkbox.Content>
          </Checkbox>

          {expired ? (
            <p className="text-danger text-sm" role="alert">
              確認の有効期限が切れました。もう一度操作をやり直してください。
            </p>
          ) : null}
          {error ? (
            <p className="text-danger text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
};
