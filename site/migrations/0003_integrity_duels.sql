-- Integrity, duels and recruits. Not idempotent (ALTER TABLE): wrangler
-- applies each migration once.

-- Board values, recomputed on the server from the per-day counts (payload v2).
-- has_days = 0 is a card from an older CLI (payload v1): shown, never ranked.
ALTER TABLE entries ADD COLUMN has_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN active_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN active_weeks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN longest_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN agents_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN longest_session INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN tokens INTEGER NOT NULL DEFAULT 0;
-- Active days in the Monday-start week week_key (UTC), as of the last publish.
ALTER TABLE entries ADD COLUMN week_key INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN week_days INTEGER NOT NULL DEFAULT 0;
-- 1 when a day went over a plausibility bound. Sticky. suspect_reason holds short codes, never numbers.
ALTER TABLE entries ADD COLUMN suspect INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN suspect_reason TEXT;
-- The merged, capped per-day counts as JSON: [{a, d: [[doy, sessions, prompts, tokens, minutes]]}].
-- Never served. Frozen days come from here on a republish.
ALTER TABLE entries ADD COLUMN days TEXT;

-- Who claimed the handle, as a salted hash of the IP, and who invited it. Both set once, on the first publish.
ALTER TABLE handles ADD COLUMN ip_hash TEXT;
ALTER TABLE handles ADD COLUMN referred_by TEXT;
CREATE INDEX IF NOT EXISTS handles_referred_by ON handles (referred_by);

CREATE INDEX IF NOT EXISTS entries_year_days ON entries (year, active_days DESC, active_weeks DESC, longest_streak DESC);
CREATE INDEX IF NOT EXISTS entries_year_week ON entries (year, week_key, week_days DESC);

-- A duel: handle a published with handle b as its opponent (npx devwrap vs b). Crews read both directions.
CREATE TABLE IF NOT EXISTS duels (
  a           TEXT NOT NULL,
  b           TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE INDEX IF NOT EXISTS duels_b ON duels (b);

-- npx devwrap vs <target> fetches: one row per target, IP hash and UTC day.
-- Counts "people dueled you since last time". No handle of the caller, no raw IP.
CREATE TABLE IF NOT EXISTS vs_hits (
  target      TEXT NOT NULL,
  ip_hash     TEXT NOT NULL,
  day         INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (target, ip_hash, day)
);
CREATE INDEX IF NOT EXISTS vs_hits_target_time ON vs_hits (target, created_at);
