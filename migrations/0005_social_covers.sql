-- Optional first-party social image storage; no existing data is changed.
CREATE TABLE IF NOT EXISTS article_social_covers (
  article_id TEXT PRIMARY KEY NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp')),
  image_bytes BLOB NOT NULL CHECK(length(image_bytes) BETWEEN 1 AND 450000),
  created_at TEXT NOT NULL
);
