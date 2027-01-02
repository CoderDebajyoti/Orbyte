import type { APIRoute } from 'astro';
import { getD1Database } from '../../lib/db';
import { storedCoverResponse } from '../../lib/social-cover-storage';
import { getPublishedArticleBySlug } from '../../lib/articles-repo';
import { hasArticleCover } from '../../data/articles';
import { DEFAULT_SOCIAL_IMAGE, fetchSourceCover, allowedSourceCover } from '../../lib/social-metadata';

export const GET: APIRoute = async ({ params, url }) => {
  const slug = params.slug ?? '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return new Response(null,{status:404});
  const article = await getPublishedArticleBySlug(slug);
  if (!article || !hasArticleCover(article) || !allowedSourceCover(article.coverImage)) return new Response(null,{status:404});
  const image = await storedCoverResponse(getD1Database(), article.id, article.coverImage) ?? await fetchSourceCover(article.coverImage);
  return image ?? Response.redirect(new URL(DEFAULT_SOCIAL_IMAGE,url),302);
};
