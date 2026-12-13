import { Link } from "../../components/ui";
import type { LocalDraft } from "../../storage/draft-model";
import { getPlannedPublicUrl } from "../publishing/publication-view";

/**
 * Preview and production URLs.
 *
 * The editor has no local preview; the URLs point at the real Astro builds.
 * Only the URLs are rendered here to keep the property zone quiet.
 */
export type ProductionPreviewCardProps = {
  record: LocalDraft;
};

export const ProductionPreviewCard = ({
  record,
}: ProductionPreviewCardProps) => {
  const previewUrl = record.latestPublication?.previewUrl ?? null;
  const publicUrl = getPlannedPublicUrl(record.slug);

  return (
    <div className="flex flex-col gap-1 text-xs break-all">
      {previewUrl ? (
        <Link
          href={previewUrl}
          target="_blank"
          rel="noreferrer"
          aria-label="プレビューを開く"
        >
          {previewUrl}
        </Link>
      ) : null}
      <Link
        href={publicUrl}
        target="_blank"
        rel="noreferrer"
        aria-label="公開ページを開く"
      >
        {publicUrl}
      </Link>
    </div>
  );
};
