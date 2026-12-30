-- Distinguish editorial news and GitHub commit updates in Content Studio.
ALTER TABLE articles ADD COLUMN article_kind TEXT NOT NULL DEFAULT 'news'
  CHECK (article_kind IN ('news', 'github-update'));
