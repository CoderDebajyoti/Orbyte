import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ALL_ARTICLES,
  type Article,
  type ArticleSource,
} from '../src/data/articles.ts';

/**
 * Must match LOCAL_D1_DATABASE_ID in cloudflare.config.ts.
 * Targets ONLY the local Miniflare D1 database via `cf --local`.
 */
const LOCAL_D1_DATABASE_ID = '00000000-0000-4000-8000-000000000001';

interface D1BatchStatement {
  sql: string;
  params?: string[];
}

function buildArticleUpsert(article: Article): D1BatchStatement {
  return {
    sql: `
      INSERT INTO articles (
        id,
        slug,
        title,
        subtitle,
        excerpt,
        category_slug,
        category_name,
        region_focus,
        status,
        featured,
        cover_image,
        cover_alt,
        image_source_type,
        image_attribution,
        sections_json,
        ai_assisted,
        is_demonstration,
        published_at,
        updated_at
      )
      VALUES (
        ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?, ?, CAST(? AS INTEGER),
        ?, ?, NULLIF(?, ''), NULLIF(?, ''), ?,
        CAST(? AS INTEGER), CAST(? AS INTEGER), NULLIF(?, ''), NULLIF(?, '')
      )
      ON CONFLICT(id) DO UPDATE SET
        slug = excluded.slug,
        title = excluded.title,
        subtitle = excluded.subtitle,
        excerpt = excluded.excerpt,
        category_slug = excluded.category_slug,
        category_name = excluded.category_name,
        region_focus = excluded.region_focus,
        status = excluded.status,
        featured = excluded.featured,
        cover_image = excluded.cover_image,
        cover_alt = excluded.cover_alt,
        image_source_type = excluded.image_source_type,
        image_attribution = excluded.image_attribution,
        sections_json = excluded.sections_json,
        ai_assisted = excluded.ai_assisted,
        is_demonstration = excluded.is_demonstration,
        published_at = excluded.published_at,
        updated_at = excluded.updated_at
    `.trim(),
    params: [
      article.id,
      article.slug,
      article.title,
      article.subtitle ?? '',
      article.excerpt,
      article.categorySlug,
      article.category,
      article.regionFocus,
      'published',
      article.featured ? '1' : '0',
      article.coverImage,
      article.coverAlt,
      article.imageSourceType ?? '',
      article.imageAttribution ?? '',
      JSON.stringify(article.sections),
      article.aiAssisted ? '1' : '0',
      article.isDemonstration ? '1' : '0',
      article.publishedAt,
      article.updatedAt ?? '',
    ],
  };
}

function buildSourceUpsert(
  articleId: string,
  source: ArticleSource,
  index: number
): D1BatchStatement {
  const stableSourceId = `${articleId}-src-${String(index + 1).padStart(2, '0')}`;
  return {
    sql: `
      INSERT INTO article_sources (
        id,
        article_id,
        title,
        publisher,
        url,
        published_at,
        display_date,
        verified,
        sort_order
      )
      VALUES (
        ?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''),
        CAST(? AS INTEGER), CAST(? AS INTEGER)
      )
      ON CONFLICT(id) DO UPDATE SET
        article_id = excluded.article_id,
        title = excluded.title,
        publisher = excluded.publisher,
        url = excluded.url,
        published_at = excluded.published_at,
        display_date = excluded.display_date,
        verified = excluded.verified,
        sort_order = excluded.sort_order
    `.trim(),
    params: [
      stableSourceId,
      articleId,
      source.title,
      source.publisher,
      source.url,
      source.publishedAt ?? '',
      source.displayDate ?? '',
      '0',
      String(index),
    ],
  };
}

function runCfD1RawLocal(
  cfBinPath: string,
  args: string[]
): string {
  const result = spawnSync(
    process.execPath,
    [cfBinPath, 'd1', 'raw', LOCAL_D1_DATABASE_ID, '--local', ...args],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  if (result.status !== 0) {
    const details = [result.stdout, result.stderr].filter(Boolean).join('\n');
    throw new Error(
      `cf d1 raw --local exited with code ${result.status ?? 'unknown'}:\n${details}`
    );
  }

  return result.stdout;
}

function main(): void {
  const projectRoot = process.cwd();
  const cfBinPath = resolve(projectRoot, 'node_modules/cf/bin/cf');
  if (!existsSync(cfBinPath)) {
    throw new Error(`Cloudflare CLI binary not found at ${cfBinPath}`);
  }

  const cloudflareDir = resolve(projectRoot, '.cloudflare');
  mkdirSync(cloudflareDir, { recursive: true });
  const batchFilePath = resolve(cloudflareDir, 'seed-local-d1.batch.json');

  const statements: D1BatchStatement[] = [
    { sql: 'PRAGMA foreign_keys = ON' },
  ];

  let totalSources = 0;

  for (const article of ALL_ARTICLES) {
    statements.push(buildArticleUpsert(article));
    statements.push({
      sql: 'DELETE FROM article_sources WHERE article_id = ?',
      params: [article.id],
    });

    const sources = article.sources ?? [];
    for (let index = 0; index < sources.length; index++) {
      statements.push(buildSourceUpsert(article.id, sources[index], index));
      totalSources += 1;
    }
  }

  writeFileSync(batchFilePath, JSON.stringify({ batch: statements }), 'utf8');

  try {
    runCfD1RawLocal(cfBinPath, ['--body:file', batchFilePath]);
  } finally {
    rmSync(batchFilePath, { force: true });
  }

  const countsJson = runCfD1RawLocal(cfBinPath, [
    '--sql',
    'SELECT (SELECT COUNT(*) FROM articles) AS articles_count, (SELECT COUNT(*) FROM article_sources) AS sources_count',
  ]);
  const parsed = JSON.parse(countsJson) as Array<{
    results?: { rows?: Array<[number, number]> };
  }>;
  const countsRow = parsed[0]?.results?.rows?.[0];

  console.log(
    `Seeded ${ALL_ARTICLES.length} demonstration article(s) and ${totalSources} source(s) into local D1 (${LOCAL_D1_DATABASE_ID}).`
  );
  if (countsRow) {
    console.log(
      `Local D1 counts -> articles: ${countsRow[0]}, article_sources: ${countsRow[1]}`
    );
  }
}

main();
