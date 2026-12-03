-- devwrapped leaderboard. Idempotent: safe to apply again.
-- Raw IPs and raw delete tokens are never stored, only SHA-256 hashes.

-- Who owns a handle. The first publisher claims it for all years.
CREATE TABLE IF NOT EXISTS handles (
  handle      TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL,
  x_handle    TEXT,
  created_at  INTEGER NOT NULL
);

-- One card per handle per year. Republishing replaces the row.
CREATE TABLE IF NOT EXISTS entries (
  handle          TEXT NOT NULL REFERENCES handles(handle) ON DELETE CASCADE,
  year            INTEGER NOT NULL,
  score           INTEGER NOT NULL,
  tier            TEXT NOT NULL,
  archetype_id    TEXT NOT NULL,
  archetype_name  TEXT NOT NULL,
  rage            INTEGER NOT NULL,
  streak          INTEGER NOT NULL,
  prompts         INTEGER NOT NULL,
  demo            INTEGER NOT NULL DEFAULT 0,
  payload         TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (handle, year)
);
CREATE INDEX IF NOT EXISTS entries_year_score ON entries (year, score DESC, updated_at);
CREATE INDEX IF NOT EXISTS entries_year_rage ON entries (year, rage DESC);
CREATE INDEX IF NOT EXISTS entries_year_streak ON entries (year, streak DESC);
CREATE INDEX IF NOT EXISTS entries_updated ON entries (updated_at);

-- Fixed-window rate limit counters, keyed by a hash of the client IP.
CREATE TABLE IF NOT EXISTS hits (
  key     TEXT NOT NULL,
  bucket  INTEGER NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (key, bucket)
);

-- /github/:user results, kept 6 hours. Public GitHub data only.
CREATE TABLE IF NOT EXISTS github_cache (
  login       TEXT NOT NULL,
  year        INTEGER NOT NULL,
  data        TEXT NOT NULL,
  fetched_at  INTEGER NOT NULL,
  PRIMARY KEY (login, year)
);
