-- /github/:user results, kept 6 hours. Public GitHub data only.
-- 0001 also creates this table. This file makes sure that a database that
-- applied an earlier draft of 0001 has it too. Idempotent.
CREATE TABLE IF NOT EXISTS github_cache (
  login       TEXT NOT NULL,
  year        INTEGER NOT NULL,
  data        TEXT NOT NULL,
  fetched_at  INTEGER NOT NULL,
  PRIMARY KEY (login, year)
);
