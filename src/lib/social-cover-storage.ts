import { commonsCover, allowedSourceCover } from './social-metadata.ts';
import { GENERATED_COVER, generatedCoverKey } from './generated-cover.ts';

export const MAX_STORED_COVER_BYTES = 450_000;
type ImageMime = 'image/jpeg'|'image/png'|'image/webp';
function media(bytes:Uint8Array):ImageMime|null {
  if(bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
  if(bytes.length>=8 && [137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)) return 'image/png';
  if(bytes.length>=12 && String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP') return 'image/webp';
  return null;
}
export function decodeStoredCover(value:unknown):{bytes:ArrayBuffer;mime:ImageMime}|null {
  if(typeof value!=='string'||value.length>600_000||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const decoded=atob(value);
    if(!decoded.length||decoded.length>MAX_STORED_COVER_BYTES) return null;
    const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0));
    const mime=media(bytes);
    return mime ? {bytes:bytes.buffer,mime} : null;
  } catch {return null;}
}
type GeneratedSpec={title:string;category:string;date:string;key:string};
export async function generatedCoverSpec(db:D1Database, articleId:string):Promise<GeneratedSpec|null>{
  const row=await db.prepare("SELECT title,category_slug,created_at FROM articles WHERE id=? AND cover_image=? AND status IN ('draft','published') AND is_demonstration=0").bind(articleId,GENERATED_COVER).first<{title:string;category_slug:string;created_at:string}>();
  if(!row)return null;
  const date=row.created_at.slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  return {title:row.title,category:row.category_slug,date,key:generatedCoverKey(row.title,row.category_slug,date)};
}
function generatedPng(bytes:Uint8Array):boolean {
  if(media(bytes)!=='image/png'||bytes.byteLength<45)return false;
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  // Expected PNG IHDR, dimensions and terminal IEND; only trusted workflow can upload.
  return v.getUint32(8)===13 && String.fromCharCode(...bytes.slice(12,16))==='IHDR' &&
    v.getUint32(16)===1200 && v.getUint32(20)===675 &&
    String.fromCharCode(...bytes.slice(-8,-4))==='IEND';
}
export async function generatedCoverAvailable(db:D1Database|null,articleId:string,key:string):Promise<boolean>{
  if(!db||!key.startsWith('generated:v2:'))return false;
  try{
    return Boolean(await db.prepare("SELECT article_id FROM article_social_covers WHERE article_id=? AND source_url=? AND mime_type='image/png'").bind(articleId,key).first());
  }catch{return false}
}
export async function storeAutomatedCover(db:D1Database, id:string, value:unknown, now=new Date(), suppliedGeneratedKey?:unknown,suppliedSourceUrl?:unknown){
  const image=decodeStoredCover(value);
  if(!image) return {status:'invalid_image'};
  let run=await db.prepare("SELECT article_id, candidate_json FROM automation_runs WHERE id=? AND status IN ('draft','published')").bind(id).first<{article_id:string;candidate_json:string}>();
  if(!run?.article_id){
    try { run=await db.prepare("SELECT article_id, candidate_json FROM manual_generation_runs WHERE id=? AND status IN ('draft','published')").bind(id).first<{article_id:string;candidate_json:string}>(); } catch { /* Manual migration not installed. */ }
  }
  if(!run?.article_id) return {status:'no_article'};
  if(suppliedGeneratedKey!==undefined){
    const spec=await generatedCoverSpec(db,run.article_id);
    if(!spec||suppliedGeneratedKey!==spec.key||image.mime!=='image/png'||!generatedPng(new Uint8Array(image.bytes)))return {status:'no_approved_cover'};
    // Confirm current metadata still matches the supplied render; update stale first-party cover safely.
    const result=await db.prepare("INSERT INTO article_social_covers(article_id,source_url,mime_type,image_bytes,created_at) SELECT id,?,?,?,? FROM articles WHERE id=? AND cover_image=? AND title=? AND category_slug=? AND substr(created_at,1,10)=? AND status IN ('draft','published') AND is_demonstration=0 ON CONFLICT(article_id) DO UPDATE SET source_url=excluded.source_url,mime_type=excluded.mime_type,image_bytes=excluded.image_bytes,created_at=excluded.created_at WHERE article_social_covers.source_url<>excluded.source_url")
      .bind(spec.key,image.mime,image.bytes,now.toISOString(),run.article_id,GENERATED_COVER,spec.title,spec.category,spec.date).run();
    return {status:Number(result.meta?.changes)===1?'cover_stored':'unchanged'};
  }
  let source=JSON.parse(run.candidate_json)?.photo?.url;
  if(typeof suppliedSourceUrl==='string'&&commonsCover(suppliedSourceUrl)&&!source){
    const listed=await db.prepare("SELECT cover_image FROM articles WHERE id=? AND cover_image=? AND image_source_type='licensed' AND status IN ('draft','published') AND is_demonstration=0").bind(run.article_id,suppliedSourceUrl).first<{cover_image:string}>();
    source=listed?.cover_image;
  }
  if(typeof source!=='string'||!allowedSourceCover(source)||suppliedSourceUrl!==undefined&&suppliedSourceUrl!==source) return {status:'no_approved_cover'};
  if(commonsCover(source)&&image.mime!=='image/jpeg')return {status:'invalid_image'};
  // Insert only for the article created by this verified run, with the original source still selected.
  const result=await db.prepare("INSERT OR IGNORE INTO article_social_covers(article_id,source_url,mime_type,image_bytes,created_at) SELECT id,?,?,?,? FROM articles WHERE id=? AND cover_image=? AND status IN ('draft','published') AND is_demonstration=0")
    .bind(source,image.mime,image.bytes,now.toISOString(),run.article_id,source).run();
  return {status:Number(result.meta?.changes)===1?'cover_stored':'unchanged'};
}
export async function storedCoverResponse(db:D1Database|null, articleId:string, source:string):Promise<Response|null> {
  if(!db||(!allowedSourceCover(source)&&!source.startsWith('generated:v2:'))) return null;
  try {
    const row=await db.prepare("SELECT mime_type,image_bytes FROM article_social_covers WHERE article_id=? AND source_url=?").bind(articleId,source).first<{mime_type:string;image_bytes:unknown}>();
    if(!row) return null;
    const raw=row.image_bytes;
    const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):ArrayBuffer.isView(raw)?new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength):Array.isArray(raw)?Uint8Array.from(raw):null;
    if(!bytes||bytes.length>MAX_STORED_COVER_BYTES||media(bytes)!==row.mime_type||(source.startsWith('generated:v2:')&&!generatedPng(bytes))) return null;
    const buffer=new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return new Response(buffer,{headers:{'Content-Type':row.mime_type,'Cache-Control':'public, max-age=3600, s-maxage=86400','X-Content-Type-Options':'nosniff'}});
  } catch { return null; }
}
