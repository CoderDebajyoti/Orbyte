import type { APIRoute } from 'astro';
import { getPublishedArticleBySlug } from '../../lib/articles-repo';
import { isGeneratedCoverPath, renderGeneratedCover } from '../../lib/generated-cover';
export const GET: APIRoute=async ({params})=>{
  const slug=params.slug??'';
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return new Response(null,{status:404});
  const a=await getPublishedArticleBySlug(slug);
  if(!a||!isGeneratedCoverPath(a.coverImage))return new Response(null,{status:404});
  return new Response(renderGeneratedCover(a.title,a.categorySlug,a.publishedAt),{headers:{
    'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'public, max-age=300, s-maxage=300',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'none'; sandbox"
  }});
};
