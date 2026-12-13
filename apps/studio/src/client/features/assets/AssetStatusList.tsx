import { Card } from "../../components/ui";
import type { LocalAsset } from "../../storage/draft-model";

/**
 * Upload state of images referenced by the draft.
 *
 * Local-first uploads insert the image immediately and upload in the
 * background; failures are retried by the next sync and shown here.
 */
const statusLabels: Readonly<Record<LocalAsset["syncStatus"], string>> = {
  pending: "アップロード待ち",
  uploading: "アップロード中…",
  uploaded: "アップロード済み",
  error: "アップロード失敗",
};

export type AssetStatusListProps = {
  assets: readonly LocalAsset[];
};

export const AssetStatusList = ({ assets }: AssetStatusListProps) => {
  const visible = assets.filter((asset) => asset.hasLocalBytes);
  if (visible.length === 0) return null;

  return (
    <Card aria-label="画像のアップロード状態">
      <Card.Header>
        <Card.Title>画像</Card.Title>
      </Card.Header>
      <Card.Content>
        <ul className="flex flex-col gap-1">
          {visible.map((asset) => (
            <li
              key={asset.id ?? asset.filename}
              className="flex flex-wrap items-center gap-2 text-xs"
              data-status={asset.syncStatus}
            >
              <code className="font-mono">{asset.filename}</code>
              <span className="text-muted">
                {statusLabels[asset.syncStatus]}
              </span>
              {asset.lastError ? (
                <span className="text-danger" role="alert">
                  {asset.lastError}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-muted mt-2 text-xs">
          アップロードに失敗した画像は次回の同期で再試行されます。
        </p>
      </Card.Content>
    </Card>
  );
};
