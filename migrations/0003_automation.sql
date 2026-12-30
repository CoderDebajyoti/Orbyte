-- Disabled by default; manual administrator activation is required.
CREATE TABLE automation_settings (
  id INTEGER PRIMARY KEY CHECK (id=1),
  mode TEXT NOT NULL CHECK (mode IN ('off','draft','publish')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO automation_settings (id,mode) VALUES (1,'off');
CREATE TABLE automation_runs (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL UNIQUE,
  day_utc TEXT NOT NULL UNIQUE,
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
CREATE INDEX idx_automation_week ON automation_runs(week_ist,kind);
CREATE INDEX idx_automation_source ON automation_runs(source_url,status);
CREATE INDEX idx_automation_title ON automation_runs(title_key,status);
