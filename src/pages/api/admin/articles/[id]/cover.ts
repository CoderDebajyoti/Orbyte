import type { APIRoute } from 'astro';
import { getD1Database } from '../../../../../lib/db.ts';
import { getAdminArticle, ArticleValidationError } from '../../../../../lib/admin/articles.ts';
import { regenerateArticleCover } from '../../../../../lib/admin/regenerate-cover.ts';
import { storedCoverResponse } from '../../../../../lib/social-cover-storage.ts';
import { checkAuthRateLimit } from '../../../../../lib/auth/config.ts';
export const prerender=false;
export const GET: APIRoute=async({locals,params})=>{
  if(!locals.adminSession)return new Response(null,{status:401});
  const db=getD1Database();if(!db)return new Response(null,{status:503});
  const article=await getAdminArticle(db,params.id??'');
  if(!article)return new Response(null,{status:404});
  const cover=await storedCoverResponse(db,article.row.id,article.row.cover_image);
  return cover??new Response(null,{status:404});
};
export const POST: APIRoute=async({locals,params,request})=>{
  if(!locals.adminSession)return Response.json({error:'Sign in again.'},{status:401});
  const db=getD1Database();if(!db)return Response.json({error:'Database unavailable.'},{status:503});
  try{
    if(!(await checkAuthRateLimit(request)).allowed)return Response.json({error:'Too many requests. Wait a minute and retry.'},{status:429});
    if(Number(request.headers.get('content-length')??0)>24000)return Response.json({error:'Request too large.'},{status:413});
    const body=await request.text();if(body.length>24000)return Response.json({error:'Request too large.'},{status:413});
    const data=JSON.parse(body||'{}');
    const previous=Array.isArray(data.previous)?data.previous.filter((v:unknown):v is string=>typeof v==='string'&&v.length<=2048).slice(-10):[];
    const result=await regenerateArticleCover(db,params.id??'',previous);
    return result?Response.json(result):Response.json({error:'No different licensed photo found. Existing cover kept.'},{status:404});
  }catch(e){return Response.json({error:e instanceof ArticleValidationError?e.message:'Cover could not be replaced. Existing cover kept.'},{status:e instanceof ArticleValidationError?e.status:503});}
};
