import {
  ALL_ARTICLES,
  ARTICLE_SECTION_ORDER,
  FEATURED_ARTICLE,
  LATEST_ARTICLES,
  getRelatedArticles,
  type Article,
  type ArticleCategory,
  type ArticleSections,
  type ArticleSource,
  type ImageSourceType,
} from '../data/articles';
import { getD1Database, isSchemaUninitializedError } from './db';
import { GENERATED_COVER, generatedCoverPath } from './generated-cover';

interface ArticleRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  excerpt: string;
  category_slug: string;
  category_name: string;
  region_focus: string;
  status: string;
  featured: number;
  cover_image: string;
  cover_alt: string;
  image_source_type: string | null;
  image_attribution: string | null;
  sections_json: string;
  ai_assisted: number;
  is_demonstration: number;
  published_at: string;
  created_at: string;
  updated_at: string | null;
}

interface ArticleSourceRow {
  id: string;
  article_id: string;
  title: string;
  publisher: string;
  url: string;
  published_at: string | null;
  display_date: string | null;
  verified: number;
  sort_order: number;
}

const ARTICLE_SELECT_COLUMNS = `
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
  created_at,
  updated_at
`.trim();

const VALID_IMAGE_SOURCE_TYPES = new Set<ImageSourceType>([
  'ai-generated',
  'official',
  'licensed',
  'editorial-illustration',
  'other',
]);

const VALID_CATEGORIES = new Set<ArticleCategory>([
  'AI & Machine Learning',
  'Robotics & Drones',
  'Cybersecurity',
  'Software & Development',
  'Software Engineering',
  'Cloud & DevOps',
  'Space & Research',
  'Semiconductors & Hardware',
  'Startups & Innovation',
]);

const DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const DISPLAY_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatPublishedDisplay(publishedAt: string): {
  displayDate: string;
  displayTime: string;
} {
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) {
    return {
      displayDate: publishedAt,
      displayTime: 'IST',
    };
  }
  return {
    displayDate: DISPLAY_DATE_FORMATTER.format(date),
    displayTime: `${DISPLAY_TIME_FORMATTER.format(date)} IST`,
  };
}

export function parseSectionsJson(raw: string): ArticleSections {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      console.warn('[articles-repo] Invalid sections_json shape (expected object).');
      return {};
    }

    const record = parsed as Record<string, unknown>;
    const sections: ArticleSections = {};

    for (const def of ARTICLE_SECTION_ORDER) {
      const value = record[def.key];
      if (Array.isArray(value)) {
        const paragraphs = value.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0
        );
        if (paragraphs.length > 0) {
          sections[def.key] = paragraphs;
        }
      }
    }

    return sections;
  } catch (error) {
    console.warn('[articles-repo] Failed to parse sections_json:', error);
    return {};
  }
}

function normalizeCategory(categoryName: string): ArticleCategory {
  if (VALID_CATEGORIES.has(categoryName as ArticleCategory)) {
    return categoryName as ArticleCategory;
  }
  return categoryName as ArticleCategory;
}

function normalizeImageSourceType(
  value: string | null
): ImageSourceType | undefined {
  if (value && VALID_IMAGE_SOURCE_TYPES.has(value as ImageSourceType)) {
    return value as ImageSourceType;
  }
  return undefined;
}

function mapSourceRow(row: ArticleSourceRow): ArticleSource {
  return {
    title: row.title,
    publisher: row.publisher,
    url: row.url,
    publishedAt: row.published_at ?? undefined,
    displayDate: row.display_date ?? undefined,
  };
}

function mapRowToArticle(
  row: ArticleRow,
  sources: ArticleSource[] = []
): Article {
  const { displayDate, displayTime } = formatPublishedDisplay(row.published_at);

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? undefined,
    excerpt: row.excerpt,
    category: normalizeCategory(row.category_name),
    categorySlug: row.category_slug,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? undefined,
    displayDate,
    displayTime,
    coverImage: row.cover_image===GENERATED_COVER?generatedCoverPath(row.slug,row.updated_at??undefined):row.cover_image,
    coverAlt: row.cover_alt,
    imageSourceType: normalizeImageSourceType(row.image_source_type),
    imageAttribution: row.image_attribution ?? undefined,
    featured: row.featured === 1,
    regionFocus: row.region_focus === 'Global' ? 'Global' : 'India',
    aiAssisted: row.ai_assisted === 1,
    isDemonstration: row.is_demonstration === 1,
    sections: parseSectionsJson(row.sections_json),
    sources,
  };
}

function resolveDatabase(db?: D1Database | null): D1Database | null {
  return db === undefined ? getD1Database() : db;
}

export interface HomepageArticlesResult {
  featured: Article | null;
  latest: Article[];
}

export async function getPublishedHomepageArticles(
  db?: D1Database | null
): Promise<HomepageArticlesResult> {
  const database = resolveDatabase(db);
  if (!database) {
    console.warn(
      '[articles-repo] Falling back to static demonstration articles for homepage (D1 unavailable).'
    );
    return {
      featured: FEATURED_ARTICLE,
      latest: LATEST_ARTICLES,
    };
  }

  try {
    const featuredRow = await database
      .prepare(
        `SELECT ${ARTICLE_SELECT_COLUMNS}
         FROM articles
         WHERE status = 'published' AND article_kind = 'news'
         ORDER BY featured DESC, published_at DESC
         LIMIT 1`
      )
      .first<ArticleRow>();

    if (!featuredRow) {
      return { featured: null, latest: [] };
    }

    const latestResult = await database
      .prepare(
        `SELECT ${ARTICLE_SELECT_COLUMNS}
         FROM articles
         WHERE status = 'published' AND article_kind = 'news' AND id != ?
         ORDER BY published_at DESC
         LIMIT 6`
      )
      .bind(featuredRow.id)
      .all<ArticleRow>();

    return {
      featured: mapRowToArticle(featuredRow),
      latest: (latestResult.results ?? []).map((row) => mapRowToArticle(row)),
    };
  } catch (error) {
    if (isSchemaUninitializedError(error)) {
      console.warn(
        '[articles-repo] D1 schema not initialized; falling back to static demonstration articles for homepage.'
      );
      return {
        featured: FEATURED_ARTICLE,
        latest: LATEST_ARTICLES,
      };
    }
    console.error('[articles-repo] Error loading homepage articles from D1:', error);
    throw error;
  }
}

export async function getPublishedArticleBySlug(
  slug: string,
  db?: D1Database | null
): Promise<Article | null> {
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) {
    return null;
  }

  const database = resolveDatabase(db);
  if (!database) {
    console.warn(
      '[articles-repo] Falling back to static demonstration articles for slug lookup (D1 unavailable).'
    );
    return ALL_ARTICLES.find((article) => article.slug === normalizedSlug) ?? null;
  }

  try {
    const articleRow = await database
      .prepare(
        `SELECT ${ARTICLE_SELECT_COLUMNS}
         FROM articles
         WHERE slug = ? AND status = 'published'
         LIMIT 1`
      )
      .bind(normalizedSlug)
      .first<ArticleRow>();

    if (!articleRow) {
      return null;
    }

    const sourcesResult = await database
      .prepare(
        `SELECT id, article_id, title, publisher, url, published_at, display_date, verified, sort_order
         FROM article_sources
         WHERE article_id = ?
         ORDER BY sort_order ASC`
      )
      .bind(articleRow.id)
      .all<ArticleSourceRow>();

    const sources = (sourcesResult.results ?? []).map(mapSourceRow);
    return mapRowToArticle(articleRow, sources);
  } catch (error) {
    if (isSchemaUninitializedError(error)) {
      console.warn(
        '[articles-repo] D1 schema not initialized; falling back to static demonstration articles for slug lookup.'
      );
      return ALL_ARTICLES.find((article) => article.slug === normalizedSlug) ?? null;
    }
    console.error(
      `[articles-repo] Error loading article "${normalizedSlug}" from D1:`,
      error
    );
    throw error;
  }
}

export async function getPublishedRelatedArticles(
  currentArticle: Article,
  limit = 3,
  db?: D1Database | null
): Promise<Article[]> {
  const safeLimit = Math.max(0, Math.min(12, Math.floor(limit)));
  if (safeLimit === 0) {
    return [];
  }

  const database = resolveDatabase(db);
  if (!database) {
    return getRelatedArticles(currentArticle, safeLimit);
  }

  try {
    const result = await database
      .prepare(
        `SELECT ${ARTICLE_SELECT_COLUMNS}
         FROM articles
         WHERE status = 'published' AND id != ?
         ORDER BY CASE WHEN category_slug = ? THEN 0 ELSE 1 END, published_at DESC
         LIMIT ?`
      )
      .bind(currentArticle.id, currentArticle.categorySlug, safeLimit)
      .all<ArticleRow>();

    return (result.results ?? []).map((row) => mapRowToArticle(row));
  } catch (error) {
    if (isSchemaUninitializedError(error)) {
      console.warn(
        '[articles-repo] D1 schema not initialized; falling back to static related articles.'
      );
      return getRelatedArticles(currentArticle, safeLimit);
    }
    console.error(
      `[articles-repo] Error loading related articles for "${currentArticle.slug}" from D1:`,
      error
    );
    throw error;
  }
}
