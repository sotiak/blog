-- Audit log for operations that write to GitHub (spec §17.1).
--
-- The log deliberately stores identifiers and hashes only. Draft bodies,
-- frontmatter, tokens and private keys must never be written here.

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  draft_revision INTEGER NOT NULL,
  snapshot_hash TEXT NOT NULL,
  result TEXT NOT NULL,
  commit_sha TEXT,
  pr_number INTEGER,
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX audit_logs_draft_id_idx
  ON audit_logs(draft_id);

CREATE INDEX audit_logs_created_at_idx
  ON audit_logs(created_at);
