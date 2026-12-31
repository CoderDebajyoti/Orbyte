-- Privacy-first aggregate counts: no visitor identifiers, IPs, URLs or event logs.
CREATE TABLE IF NOT EXISTS analytics_daily (
  day TEXT PRIMARY KEY NOT NULL CHECK(length(day) = 10),
  page_views INTEGER NOT NULL DEFAULT 0 CHECK(page_views BETWEEN 0 AND 5000),
  home_views INTEGER NOT NULL DEFAULT 0 CHECK(home_views >= 0),
  activity_views INTEGER NOT NULL DEFAULT 0 CHECK(activity_views >= 0),
  article_views INTEGER NOT NULL DEFAULT 0 CHECK(article_views >= 0),
  article_counts TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(article_counts) AND json_type(article_counts) = 'object'),
  CHECK(page_views = home_views + activity_views + article_views)
) WITHOUT ROWID;
