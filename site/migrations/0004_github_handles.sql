-- GitHub usernames as handles. Not idempotent (ALTER TABLE): wrangler applies
-- each migration once. The Worker reads these columns only after it sees them,
-- so a deploy before this migration keeps working without them.

-- The handle as typed ("Octo-Cat"). handles.handle stays lowercased. NULL for old handles.
ALTER TABLE handles ADD COLUMN display TEXT;
-- 1 when the handle was claimed under the GitHub rule. The profile then links to github.com/<handle>.
ALTER TABLE handles ADD COLUMN github INTEGER NOT NULL DEFAULT 0;

-- Does a GitHub login exist? found = 1 for 7 days, found = 0 for 1 hour. Public data only.
CREATE TABLE IF NOT EXISTS github_users (
  key         TEXT PRIMARY KEY,
  found       INTEGER NOT NULL,
  login       TEXT,
  fetched_at  INTEGER NOT NULL
);
