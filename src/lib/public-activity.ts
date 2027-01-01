export interface PublicActivity {
  slug: string;
  title: string;
  date: string;
  repository: string;
  excerpt: string;
}

export async function getPublicActivity(db: D1Database | null, limit = 2, offset = 0): Promise<PublicActivity[]> {
  if (!db) return [];
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(50, limit)) : 2;
  const safeOffset = Number.isSafeInteger(offset) ? Math.max(0, offset) : 0;
  try {
    const result = await db.prepare(`
      SELECT a.slug, a.title, a.excerpt, a.published_at, s.url, s.published_at AS source_date,
             (SELECT COUNT(DISTINCT substr(url,1,instr(url,'/commit/')-1)) FROM article_sources WHERE article_id=a.id AND verified=1 AND url LIKE 'https://github.com/CoderDebajyoti/%/commit/%') AS project_count
      FROM articles a
      JOIN article_sources s ON s.id = (
        SELECT id FROM article_sources
        WHERE article_id = a.id AND (verified = 1 OR EXISTS (SELECT 1 FROM automation_runs r WHERE r.article_id = a.id AND r.source_url = article_sources.url AND r.status IN ('draft','published')))
          AND url LIKE 'https://github.com/CoderDebajyoti/%/commit/%'
        ORDER BY sort_order ASC, id ASC LIMIT 1
      )
      WHERE a.status = 'published' AND a.article_kind = 'github-update'
        AND a.is_demonstration = 0
      ORDER BY julianday(a.published_at) DESC, a.id ASC LIMIT ? OFFSET ?
    `).bind(safeLimit, safeOffset).all<{slug: string; title: string; excerpt: string; published_at: string; url: string; source_date: string | null; project_count:number}>();
    return (result.results ?? []).flatMap(row => {
      const match = /^https:\/\/github\.com\/CoderDebajyoti\/([a-zA-Z0-9_.-]+)\/commit\/[a-fA-F0-9]{7,64}$/i.exec(row.url);
      if (!match) return [];
      const date = row.source_date && Number.isFinite(Date.parse(row.source_date)) ? row.source_date : row.published_at;
      if (!Number.isFinite(Date.parse(date))) return [];
      return [{ slug: row.slug, title: row.title, excerpt: row.excerpt, date, repository: Number(row.project_count)>1 ? 'Multiple projects' : match[1] }];
    });
  } catch (error) {
    console.warn('[public-activity] Unable to load published build updates.', error);
    return [];
  }
}
