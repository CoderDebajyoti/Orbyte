import type { APIRoute } from 'astro';
import { getD1Database } from '../../../../../lib/db.ts';
import { getAdminArticle } from '../../../../../lib/admin/articles.ts';
import { allowedSourceCover, fetchSourceCover } from '../../../../../lib/social-metadata.ts';
import { generatedCoverKey, renderGeneratedCover } from '../../../../../lib/generated-cover.ts';
import { storedCoverResponse } from '../../../../../lib/social-cover-storage.ts';
export const prerender=false;
export const GET:APIRoute=async({params,locals})=>{
  if(!locals.adminSession)return new Response(null,{status:401});
  const db=getD1Database();if(!db)return new Response(null,{status:503});
  const a=await getAdminArticle(db,params.id??'');
  if(!a||a.row.status!=='published'||a.row.is_demonstration)return new Response(null,{status:404});
  const {id,title,category_slug,created_at,cover_image,image_attribution}=a.row;
  let result:Response|null=null;
  if(cover_image==='generated'){
    result=await storedCoverResponse(db,id,generatedCoverKey(title,category_slug,created_at));
    if(!result)return new Response(renderGeneratedCover(title,category_slug,created_at),{headers:{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }else if(allowedSourceCover(cover_image)&&image_attribution){
    result=await storedCoverResponse(db,id,cover_image)??await fetchSourceCover(cover_image);
  }
  // Do not return a logo or an unrelated replacement when the actual cover is unavailable.
  if(!result)return new Response(null,{status:404});
  return new Response(result.body,{headers:{'Content-Type':result.headers.get('content-type')??'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
};
