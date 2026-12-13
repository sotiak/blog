import type { PublicationStage } from "../../../shared/contracts";
import { visibilityLabels } from "../../../shared/contracts";
import {
  canCancelStage,
  canRetryStage,
  isInFlightStage,
} from "../../../shared/publication-state";
import { Spinner } from "../../components/Status";
import {
  Alert,
  Button,
  Card,
  Chip,
  Link,
  ProgressBar,
  Separator,
  Table,
} from "../../components/ui";
import type { LocalDraft } from "../../storage/draft-model";
import {
  deriveRecordVisibility,
  formatPublicationStage,
  formatRecordVisibility,
  getCommitUrl,
  getPullRequestUrl,
  isPreviewStale,
  summarizeChecks,
} from "./publication-view";
import { PublishActionButtons } from "./PublishActions";
import type { PublicationController } from "./use-publication";

/**
 * Revision tracking and publication status card (spec §15, ADR 0017).
 *
 * Sync state and publication state are displayed separately. A successful
 * GitHub commit is never presented as a production publish.
 */
const mergeStateLabels: Readonly<Record<string, string>> = {
  unknown: "不明",
  open: "PR オープン",
  auto_merge_enabled: "自動マージ有効",
  merged: "マージ済み",
  closed: "クローズ済み",
};

const deploymentLabels: Readonly<Record<string, string>> = {
  unknown: "不明",
  pending: "デプロイ中",
  success: "デプロイ成功",
  failure: "デプロイ失敗",
};

const formatSha = (sha: string | null): string =>
  sha === null ? "—" : sha.slice(0, 7);

const stageSteps = [
  "private",
  "committed",
  "draft_pr",
  "preview_ready",
  "pending_checks",
  "pending_merge",
  "pending_deployment",
  "published",
] as const satisfies readonly PublicationStage[];

const stageStepLabels = [
  "下書き",
  "Commit",
  "PR",
  "Preview",
  "チェック",
  "マージ",
  "デプロイ",
  "公開",
];

const stageProgress = (stage: PublicationStage): string | null => {
  if (isInFlightStage(stage)) {
    return "公開処理を実行中です。5 秒ごとに状態を確認します。";
  }
  if (stage === "failed")
    return "公開処理に失敗しました。Retry で再試行できます。";
  if (stage === "cancelled") return "公開処理は取消されました。";
  if (stage === "published") return "本番サイトに公開されました。";
  return null;
};

export type PublicationStatusCardProps = {
  record: LocalDraft;
  controller: PublicationController;
  online: boolean;
};

export const PublicationStatusCard = ({
  record,
  controller,
  online,
}: PublicationStatusCardProps) => {
  const visibility = deriveRecordVisibility(record);
  const stage =
    controller.tracking?.publication.status ??
    record.latestPublication?.stage ??
    null;
  const inFlight = stage !== null && isInFlightStage(stage);
  const previewUrl =
    controller.tracking?.tracking.previewUrl ??
    record.latestPublication?.previewUrl ??
    null;
  const commitSha =
    controller.tracking?.publication.commitSha ??
    record.latestPublication?.commitSha ??
    null;
  const prNumber =
    controller.tracking?.publication.prNumber ??
    record.latestPublication?.prNumber ??
    null;
  const commitUrl =
    controller.tracking?.tracking.commitUrl ?? getCommitUrl(commitSha);
  const prUrl =
    controller.tracking?.tracking.prUrl ?? getPullRequestUrl(prNumber);
  const canRetry = stage !== null && canRetryStage(stage);
  const canCancel = stage !== null && canCancelStage(stage);

  const activeIndex =
    stage === null || stage === "failed" || stage === "cancelled"
      ? -1
      : stageSteps.indexOf(stage);
  const progress =
    activeIndex < 0
      ? 0
      : Math.round((activeIndex / (stageSteps.length - 1)) * 100);

  const revisionRows = [
    { label: "ローカル変更", value: record.localRevision },
    { label: "同期済み", value: record.serverRevision },
    { label: "GitHub 反映済み", value: record.committedRevision ?? "—" },
    { label: "Preview", value: record.previewRevision ?? "—" },
    { label: "本番公開", value: record.publishedRevision ?? "—" },
  ];

  return (
    <Card aria-label="公開状態">
      <Card.Header
        className="flex flex-row flex-wrap items-center justify-between gap-2"
        style={{ flexDirection: "row", alignItems: "center" }}
      >
        <Card.Title>公開</Card.Title>
        <span className="flex items-center gap-2">
          <Chip size="sm" variant="soft" color="default">
            {visibilityLabels[visibility]}
          </Chip>
          {inFlight ? <Spinner label="公開処理中" /> : null}
        </span>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        {/* Actions stay at the top so they are visible without scrolling. */}
        <PublishActionButtons
          record={record}
          online={online}
          controller={controller}
        />

        <p className="text-muted text-xs">
          見え方: {formatRecordVisibility(record)}
        </p>

        <ProgressBar aria-label="公開ステージ" size="sm" value={progress}>
          <div className="text-muted flex justify-between text-[11px]">
            <span>{stageStepLabels[0]}</span>
            <span>{stageStepLabels[stageStepLabels.length - 1]}</span>
          </div>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>

        <Table>
          <Table.ScrollContainer>
            <Table.Content aria-label="リビジョン" className="min-w-0">
              <Table.Header>
                <Table.Column isRowHeader>項目</Table.Column>
                <Table.Column>値</Table.Column>
              </Table.Header>
              <Table.Body>
                {revisionRows.map((row) => (
                  <Table.Row key={row.label}>
                    <Table.Cell>{row.label}</Table.Cell>
                    <Table.Cell className="font-mono">{row.value}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>

        {stage !== null ? (
          <p className="text-xs">
            最新の公開処理: <strong>{formatPublicationStage(stage)}</strong>
            {controller.tracking
              ? ` / Head ${formatSha(controller.tracking.publication.commitSha)}`
              : null}
          </p>
        ) : (
          <p className="text-muted text-xs">
            まだ GitHub に反映されていません。
          </p>
        )}

        {stage && stageProgress(stage) ? (
          <p className="text-muted text-xs">{stageProgress(stage)}</p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {commitUrl ? (
            <Link href={commitUrl} target="_blank" rel="noreferrer">
              Commit {formatSha(commitSha)}
            </Link>
          ) : null}
          {prUrl ? (
            <Link href={prUrl} target="_blank" rel="noreferrer">
              PR #{prNumber}
            </Link>
          ) : null}
          {previewUrl ? (
            <Link href={previewUrl} target="_blank" rel="noreferrer">
              Preview を開く
            </Link>
          ) : null}
        </div>

        {previewUrl !== null && isPreviewStale(record) ? (
          <p className="text-warning text-xs" role="status">
            この Preview
            は最新の下書き変更より前のリビジョンです。再作成してください。
          </p>
        ) : null}

        {controller.tracking ? (
          <div className="flex flex-col gap-1">
            <Separator />
            <h3 className="text-xs font-semibold">公開処理の追跡</h3>
            <p className="text-muted text-xs">
              チェック: {summarizeChecks(controller.tracking.tracking.checks)}
            </p>
            <p className="text-muted text-xs">
              マージ:{" "}
              {mergeStateLabels[controller.tracking.tracking.mergeState] ??
                "不明"}{" "}
              / デプロイ:{" "}
              {deploymentLabels[
                controller.tracking.tracking.deploymentStatus
              ] ?? "不明"}
            </p>
            {controller.tracking.tracking.error ? (
              <p className="text-danger text-xs" role="alert">
                {controller.tracking.tracking.error}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {canRetry ? (
                <Button
                  size="sm"
                  variant="outline"
                  isDisabled={!online}
                  onClick={() =>
                    void controller.retry(
                      controller.tracking?.publication.id ?? "",
                    )
                  }
                >
                  失敗した公開処理を再試行
                </Button>
              ) : null}
              {canCancel ? (
                <Button
                  size="sm"
                  variant="destructive"
                  isDisabled={!online}
                  onClick={() =>
                    void controller.cancel(
                      controller.tracking?.publication.id ?? "",
                    )
                  }
                >
                  公開処理を取消
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {controller.lastError ? (
          <Alert status="danger" className="text-xs" role="alert">
            <Alert.Content>
              <Alert.Description>{controller.lastError}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </Card.Content>
    </Card>
  );
};
