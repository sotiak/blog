-- Studio D1 schema (spec §11).
--
-- frontmatter is stored as a JSON string. Draft paths are stored in `slug` as
-- the post directory name under content/posts so legacy post paths never need
-- to be derived or rewritten.

CREATE TABLE drafts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  frontmatter TEXT NOT NULL,
  markdown TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  base_commit_sha TEXT,
  base_blob_sha TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (draft_id)
    REFERENCES drafts(id)
    ON DELETE CASCADE
);

CREATE INDEX assets_draft_id_idx
  ON assets(draft_id);

CREATE TABLE publication_intents (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  draft_revision INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL
    CHECK (action IN ('commit', 'create_pr', 'update_pr', 'publish')),
  snapshot_key TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  target_branch TEXT NOT NULL,
  expected_head_sha TEXT,
  expires_at TEXT NOT NULL,
  confirmed_at TEXT,
  consumed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (draft_id)
    REFERENCES drafts(id)
    ON DELETE CASCADE
);

CREATE INDEX publication_intents_draft_id_idx
  ON publication_intents(draft_id);

CREATE TABLE publications (
  id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL UNIQUE,
  draft_id TEXT NOT NULL,
  draft_revision INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  action TEXT NOT NULL
    CHECK (action IN ('commit', 'create_pr', 'update_pr', 'publish')),
  snapshot_key TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  branch_name TEXT,
  commit_sha TEXT,
  pr_number INTEGER,
  preview_url TEXT,
  merge_commit_sha TEXT,
  deployment_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (intent_id)
    REFERENCES publication_intents(id)
);

CREATE INDEX publications_draft_id_idx
  ON publications(draft_id);

CREATE INDEX publications_status_idx
  ON publications(status);
