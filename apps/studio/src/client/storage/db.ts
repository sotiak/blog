import Dexie, { type EntityTable } from "dexie";
import type {
  ConflictRecord,
  LocalAsset,
  LocalDraft,
  MetaRecord,
} from "./draft-model";

/**
 * IndexedDB schema for Studio's local-first storage (spec §11.2, ADR 0012).
 *
 * Only Markdown and frontmatter are persisted for drafts. Pending images are
 * stored as blobs until they are uploaded to the private bucket. Conflicts are
 * kept separately so both the local and the server version survive until the
 * user resolves them manually.
 */
export class StudioDatabase extends Dexie {
  drafts!: EntityTable<LocalDraft, "id">;
  assets!: EntityTable<LocalAsset, "id">;
  conflicts!: EntityTable<ConflictRecord, "draftId">;
  meta!: EntityTable<MetaRecord, "key">;

  constructor() {
    super("blog-studio");

    this.version(1).stores({
      drafts: "id, updatedAt, syncStatus, dirty",
      assets: "++id, draftId, syncStatus",
      conflicts: "draftId, detectedAt",
      meta: "key",
    });
  }
}

/** Shared database instance. */
export const db = new StudioDatabase();
