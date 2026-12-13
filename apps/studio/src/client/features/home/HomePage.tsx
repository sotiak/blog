import { ArrowDownUp, ChevronDown, FileText, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Card, Input } from "../../components/ui";
import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import type { LocalDraft } from "../../storage/draft-model";

/**
 * Home screen: the draft list.
 *
 * Opening a draft navigates to the editor hash route; creating one starts the
 * large compose button. Rows are local buttons with a quiet hover background
 * and a minimal amount of chrome.
 */
export type HomePageProps = {
  drafts: readonly LocalDraft[];
  online: boolean;
  creating: boolean;
  onOpenDraft: (draftId: string) => void;
  onCreate: () => void;
};

const formatDate = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ja-JP", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
};

const matchesQuery = (draft: LocalDraft, query: string): boolean => {
  if (query.length === 0) return true;
  const haystack = [
    draft.frontmatter.title,
    draft.slug,
    ...draft.frontmatter.tags,
    ...draft.frontmatter.categories,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
};

type SortKey = "updated" | "created" | "title";

const sortLabels: Readonly<Record<SortKey, string>> = {
  updated: "更新日時",
  created: "作成日時",
  title: "タイトル",
};

const sortDrafts = (drafts: LocalDraft[], sort: SortKey): LocalDraft[] => {
  const sorted = [...drafts];
  if (sort === "title") {
    sorted.sort((a, b) =>
      a.frontmatter.title.localeCompare(b.frontmatter.title, "ja"),
    );
  } else if (sort === "created") {
    sorted.sort((a, b) =>
      b.frontmatter.created.localeCompare(a.frontmatter.created),
    );
  } else {
    sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return sorted;
};

export const HomePage = ({
  drafts,
  online,
  creating,
  onOpenDraft,
  onCreate,
}: HomePageProps) => {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("updated");
  const filtered = useMemo(
    () =>
      sortDrafts(
        drafts.filter((draft) => matchesQuery(draft, query.trim())),
        sort,
      ),
    [drafts, query, sort],
  );

  return (
    <main id="studio-editor-main" className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1040px] px-6 py-12 pb-28 sm:px-10">
        <div className="mb-6 flex flex-wrap items-center justify-end gap-3">
          <div className="flex w-full max-w-xl items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              />
              <Input
                type="search"
                variant="secondary"
                aria-label="記事を検索"
                placeholder="記事を検索…"
                style={{ paddingLeft: "2.25rem" }}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button size="sm" variant="secondary" aria-label="並び替え">
                    <ArrowDownUp aria-hidden="true" />
                    {sortLabels[sort]}
                    <ChevronDown
                      aria-hidden="true"
                      className="size-3.5 opacity-60"
                    />
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-44">
                {(["updated", "created", "title"] as const).map((key) => (
                  <DropdownMenuItem key={key} onClick={() => setSort(key)}>
                    <span className="flex w-4 justify-center">
                      {sort === key ? "✓" : ""}
                    </span>
                    {sortLabels[key]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {filtered.length === 0 ? (
          <Card
            variant="transparent"
            className="flex flex-col items-center gap-4 py-20 text-center"
          >
            <div className="bg-surface-secondary flex size-12 items-center justify-center rounded-full">
              <FileText aria-hidden="true" className="text-muted size-6" />
            </div>
            <p className="text-muted text-sm">
              {drafts.length === 0
                ? "記事がありません。新規作成してください。"
                : "条件に一致する記事がありません。"}
            </p>
          </Card>
        ) : (
          <ul className="flex flex-col" aria-label="記事一覧">
            {filtered.map((draft) => {
              const title =
                draft.frontmatter.title.length > 0
                  ? draft.frontmatter.title
                  : "（無題）";
              return (
                <li key={draft.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-4 rounded-md px-4 text-left transition-colors hover:bg-[color-mix(in_oklab,var(--foreground)_5%,transparent)]"
                    onClick={() => onOpenDraft(draft.id)}
                  >
                    <span className="text-foreground min-w-0 flex-1 truncate text-[13px] font-medium">
                      {title}
                    </span>
                    <span className="text-muted hidden shrink-0 text-[12px] sm:inline">
                      {formatDate(draft.updatedAt)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Button
        size="icon"
        variant="default"
        aria-label="＋ 新規"
        isDisabled={!online || creating}
        onClick={onCreate}
        className="shadow-overlay fixed right-6 bottom-6 z-30 rounded-full"
        style={{ width: 56, height: 56, minWidth: 56, minHeight: 56 }}
      >
        <Plus aria-hidden="true" style={{ width: 24, height: 24 }} />
      </Button>
    </main>
  );
};
