-- On-demand draft jobs are separate from the unique scheduled daily runs.
CREATE TABLE manual_generation_runs (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL,
  day_utc TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('github-update','news')),
  category_slug TEXT,
  status TEXT NOT NULL CHECK(status IN ('queued','collecting','reserved','draft','failed')),
  reserved_neurons INTEGER NOT NULL CHECK(reserved_neurons BETWEEN 0 AND 1000),
  requested_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  source_url TEXT,
  title_key TEXT,
  candidate_json TEXT CHECK(candidate_json IS NULL OR json_valid(candidate_json)),
  article_id TEXT REFERENCES articles(id),
  error_code TEXT
);
CREATE INDEX idx_manual_days ON manual_generation_runs(day_ist,day_utc,status);
CREATE INDEX idx_manual_source ON manual_generation_runs(source_url,status);
