-- Keep one scheduled run per IST day. UTC is now indexed for the separate
-- account-quota ceiling rather than unique. Preserve every existing run.
CREATE TABLE automation_runs_ist (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL UNIQUE,
  day_utc TEXT NOT NULL,
  week_ist TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('news','github-update')),
  mode TEXT NOT NULL CHECK (mode IN ('draft','publish')),
  status TEXT NOT NULL CHECK (status IN ('reserved','draft','published','failed')),
  source_url TEXT NOT NULL,
  title_key TEXT NOT NULL,
  candidate_json TEXT NOT NULL CHECK(json_valid(candidate_json)),
  reserved_neurons INTEGER NOT NULL CHECK(reserved_neurons BETWEEN 1 AND 1000),
  article_id TEXT REFERENCES articles(id),
  error_code TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
INSERT INTO automation_runs_ist(id,day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,article_id,error_code,started_at,finished_at)
SELECT id,day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,article_id,error_code,started_at,finished_at FROM automation_runs;
DROP TABLE automation_runs;
ALTER TABLE automation_runs_ist RENAME TO automation_runs;
CREATE INDEX idx_automation_week ON automation_runs(week_ist,kind);
CREATE INDEX idx_automation_source ON automation_runs(source_url,status);
CREATE INDEX idx_automation_title ON automation_runs(title_key,status);
CREATE INDEX idx_automation_utc ON automation_runs(day_utc);
