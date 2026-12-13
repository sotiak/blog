import type { SyncStatus } from "../../shared/contracts";
import { syncStatusLabels } from "../../shared/contracts";
import { Chip, Spinner as HeroSpinner } from "./ui";

/**
 * Compact status primitives built on local Base UI-styled chips/spinners.
 *
 * `data-sync-status` is kept on the chip because the Playwright suite polls it.
 */
const syncChipColors: Readonly<
  Record<SyncStatus, "default" | "success" | "warning" | "danger" | "accent">
> = {
  saved_locally: "warning",
  syncing: "accent",
  synced: "success",
  offline: "default",
  conflict: "danger",
  error: "danger",
};

export const SyncStatusBadge = ({ status }: { status: SyncStatus }) => (
  <Chip variant="soft" color={syncChipColors[status]} data-sync-status={status}>
    {syncStatusLabels[status]}
  </Chip>
);

export const Spinner = ({ label }: { label?: string }) => (
  <span className="inline-flex items-center gap-2" role="status">
    <HeroSpinner />
    <span className="sr-only">{label ?? "読み込み中"}</span>
  </span>
);
