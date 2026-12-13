import type {
  Draft,
  DraftSummary,
  PublicationSummary,
  SerializedFrontmatter,
} from "../../shared/contracts";
import { internalError } from "../lib/errors";

/**
 * D1 Native API repository for drafts (spec §11.1, §12.1).
 *
 * Optimistic concurrency is enforced by `WHERE id = ? AND revision = ?`; the
 * caller maps a zero-row update to HTTP 409.
 */

export type DraftRow = {
  id: string;
  slug: string;
  frontmatter: string;
  markdown: string;
  revision: number;
  base_commit_sha: string | null;
  base_blob_sha: string | null;
  created_at: string;
  updated_at: string;
};

type DraftSummaryRow = DraftRow & {
  publication_id: string | null;
  publication_action: string | null;
  publication_status: string | null;
  publication_draft_revision: number | null;
  publication_branch_name: string | null;
  publication_commit_sha: string | null;
  publication_pr_number: number | null;
  publication_preview_url: string | null;
  publication_updated_at: string | null;
};

const parseFrontmatter = (json: string): SerializedFrontmatter => {
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("not an object");
    }
    return value as SerializedFrontmatter;
  } catch {
    throw internalError("Stored draft frontmatter could not be parsed.");
  }
};

/** Maps a D1 row to the API draft shape. */
export const mapDraftRow = (row: DraftRow): Draft => ({
  id: row.id,
  slug: row.slug,
  frontmatter: parseFrontmatter(row.frontmatter),
  markdown: row.markdown,
  revision: row.revision,
  baseCommitSha: row.base_commit_sha,
  baseBlobSha: row.base_blob_sha,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const mapPublicationSummary = (
  row: DraftSummaryRow,
): PublicationSummary | null => {
  if (
    !row.publication_id ||
    !row.publication_action ||
    !row.publication_status ||
    row.publication_draft_revision === null ||
    !row.publication_updated_at
  ) {
    return null;
  }

  return {
    id: row.publication_id,
    draftId: row.id,
    action: row.publication_action as PublicationSummary["action"],
    stage: row.publication_status as PublicationSummary["stage"],
    draftRevision: row.publication_draft_revision,
    branchName: row.publication_branch_name,
    commitSha: row.publication_commit_sha,
    prNumber: row.publication_pr_number,
    previewUrl: row.publication_preview_url,
    updatedAt: row.publication_updated_at,
  };
};

/** Lists drafts with their latest publication summary, newest first. */
export const listDrafts = async (db: D1Database): Promise<DraftSummary[]> => {
  const { results } = await db
    .prepare(
      `SELECT
         d.id, d.slug, d.frontmatter, d.markdown, d.revision,
         d.base_commit_sha, d.base_blob_sha, d.created_at, d.updated_at,
         p.id AS publication_id,
         p.action AS publication_action,
         p.status AS publication_status,
         p.draft_revision AS publication_draft_revision,
         p.branch_name AS publication_branch_name,
         p.commit_sha AS publication_commit_sha,
         p.pr_number AS publication_pr_number,
         p.preview_url AS publication_preview_url,
         p.updated_at AS publication_updated_at
       FROM drafts d
       LEFT JOIN publications p ON p.id = (
         SELECT id FROM publications
         WHERE draft_id = d.id
         ORDER BY created_at DESC, id DESC
         LIMIT 1
       )
       ORDER BY d.updated_at DESC`,
    )
    .all<DraftSummaryRow>();

  return results.map((row) => {
    const draft = mapDraftRow(row);
    return {
      id: draft.id,
      slug: draft.slug,
      frontmatter: draft.frontmatter,
      revision: draft.revision,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
      latestPublication: mapPublicationSummary(row),
    };
  });
};

/** Loads one draft. */
export const getDraft = async (
  db: D1Database,
  id: string,
): Promise<Draft | null> => {
  const row = await db
    .prepare("SELECT * FROM drafts WHERE id = ?1")
    .bind(id)
    .first<DraftRow>();

  return row ? mapDraftRow(row) : null;
};

/** Loads a draft by its content path slug. */
export const getDraftBySlug = async (
  db: D1Database,
  slug: string,
): Promise<Draft | null> => {
  const row = await db
    .prepare("SELECT * FROM drafts WHERE slug = ?1")
    .bind(slug)
    .first<DraftRow>();

  return row ? mapDraftRow(row) : null;
};

/** Inserts a new draft. */
export const insertDraft = async (
  db: D1Database,
  draft: Draft,
): Promise<void> => {
  await db
    .prepare(
      `INSERT INTO drafts
         (id, slug, frontmatter, markdown, revision,
          base_commit_sha, base_blob_sha, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
    )
    .bind(
      draft.id,
      draft.slug,
      JSON.stringify(draft.frontmatter),
      draft.markdown,
      draft.revision,
      draft.baseCommitSha,
      draft.baseBlobSha,
      draft.createdAt,
      draft.updatedAt,
    )
    .run();
};

/**
 * Updates a draft using optimistic concurrency.
 *
 * Returns the number of affected rows (0 = revision conflict).
 */
export const updateDraftAtRevision = async (
  db: D1Database,
  input: {
    id: string;
    expectedRevision: number;
    markdown?: string;
    frontmatter?: SerializedFrontmatter;
    updatedAt: string;
  },
): Promise<number> => {
  const result = await db
    .prepare(
      `UPDATE drafts
       SET markdown = COALESCE(?2, markdown),
           frontmatter = COALESCE(?3, frontmatter),
           revision = revision + 1,
           updated_at = ?4
       WHERE id = ?1 AND revision = ?5`,
    )
    .bind(
      input.id,
      input.markdown ?? null,
      input.frontmatter ? JSON.stringify(input.frontmatter) : null,
      input.updatedAt,
      input.expectedRevision,
    )
    .run();

  return result.meta.changes ?? 0;
};

/** Deletes a draft. Assets rows cascade; R2 objects are cleaned separately. */
export const deleteDraft = async (
  db: D1Database,
  id: string,
): Promise<number> => {
  const result = await db
    .prepare("DELETE FROM drafts WHERE id = ?1")
    .bind(id)
    .run();

  return result.meta.changes ?? 0;
};
