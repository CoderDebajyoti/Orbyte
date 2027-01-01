import type { APIRoute } from 'astro';
import { getD1Database } from '../../../lib/db';
import { getAdminArticle } from '../../../lib/admin/articles';
import { storedCoverResponse } from '../../../lib/social-cover-storage';
import { generatedCoverKey, renderGeneratedCover } from '../../../lib/generated-cover';
export const GET: APIRoute=async ({params})=>{
  const db=getD1Database();
  if(!db)return new Response(null,{status:404});
  const a=await getAdminArticle(db,params.id??'');
  if(!a||a.row.cover_image!=='generated')return new Response(null,{status:404});
  const {id,title,category_slug:category,created_at:date}=a.row;
  const raster=await storedCoverResponse(db,id,generatedCoverKey(title,category,date));
  if(raster)return new Response(raster.body,{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  return new Response(renderGeneratedCover(title,category,date),{headers:{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
};
