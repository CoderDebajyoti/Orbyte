-- Migration number: 0001 	 2026-12-25T20:42:55.321Z
-- Initial D1 schema for Das Tech Notes (articles, article_sources, admin_sessions)

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
  slug TEXT NOT NULL UNIQUE CHECK (length(trim(slug)) > 0),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  subtitle TEXT,
  excerpt TEXT NOT NULL CHECK (length(trim(excerpt)) > 0),
  category_slug TEXT NOT NULL CHECK (length(trim(category_slug)) > 0),
  category_name TEXT NOT NULL CHECK (length(trim(category_name)) > 0),
  region_focus TEXT NOT NULL DEFAULT 'India' CHECK (region_focus IN ('India', 'Global')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  cover_image TEXT NOT NULL CHECK (length(trim(cover_image)) > 0),
  cover_alt TEXT NOT NULL CHECK (length(trim(cover_alt)) > 0),
  image_source_type TEXT CHECK (
    image_source_type IS NULL
    OR image_source_type IN (
      'ai-generated',
      'official',
      'licensed',
      'editorial-illustration',
      'other'
    )
  ),
  image_attribution TEXT,
  sections_json TEXT NOT NULL DEFAULT '{}' CHECK (
    json_valid(sections_json)
    AND json_type(sections_json) = 'object'
  ),
  ai_assisted INTEGER NOT NULL DEFAULT 1 CHECK (ai_assisted IN (0, 1)),
  is_demonstration INTEGER NOT NULL DEFAULT 0 CHECK (is_demonstration IN (0, 1)),
  published_at TEXT,
  updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (status != 'published' OR published_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS article_sources (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  publisher TEXT NOT NULL CHECK (length(trim(publisher)) > 0),
  url TEXT NOT NULL CHECK (url LIKE 'https://%' OR url LIKE 'http://%'),
  published_at TEXT,
  display_date TEXT,
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0)
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) >= 32),
  admin_id TEXT NOT NULL CHECK (length(trim(admin_id)) > 0),
  expires_at TEXT NOT NULL CHECK (length(trim(expires_at)) > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  user_agent TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_slug
  ON articles(slug);

CREATE INDEX IF NOT EXISTS idx_articles_status_published_at
  ON articles(status, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_articles_featured_published
  ON articles(featured, published_at DESC)
  WHERE status = 'published' AND featured = 1;

CREATE INDEX IF NOT EXISTS idx_articles_category_status_published
  ON articles(category_slug, status, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_article_sources_article_id
  ON article_sources(article_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at
  ON admin_sessions(expires_at);
