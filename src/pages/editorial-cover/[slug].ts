import type { APIRoute } from 'astro';
import { getPublishedArticleBySlug } from '../../lib/articles-repo';
import { getD1Database } from '../../lib/db';
import { storedCoverResponse } from '../../lib/social-cover-storage';
import { DEFAULT_SOCIAL_IMAGE } from '../../lib/social-metadata';
import { generatedCoverKey, isGeneratedCoverPath, renderGeneratedCover } from '../../lib/generated-cover';
export const GET: APIRoute=async ({params,url})=>{
  const slug=params.slug??'';
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return new Response(null,{status:404});
  const a=await getPublishedArticleBySlug(slug);
  if(!a||!isGeneratedCoverPath(a.coverImage))return new Response(null,{status:404});
  const date=a.createdAt??a.publishedAt;
  const stored=await storedCoverResponse(getD1Database(),a.id,generatedCoverKey(a.title,a.categorySlug,date));
  if(stored)return stored;
  // If storage was unavailable, social clients get a valid raster logo rather than an unsupported SVG.
  if(url.searchParams.get('format')==='png')return Response.redirect(new URL(DEFAULT_SOCIAL_IMAGE,url),302);
  return new Response(renderGeneratedCover(a.title,a.categorySlug,date),{headers:{
    'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'public, max-age=300, s-maxage=300',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'none'; sandbox"
  }});
};
