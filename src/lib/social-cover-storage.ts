import { officialPibCover } from './social-metadata.ts';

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
export async function storeAutomatedCover(db:D1Database, id:string, value:unknown, now=new Date()){
  const image=decodeStoredCover(value);
  if(!image) return {status:'invalid_image'};
  let run=await db.prepare("SELECT article_id, candidate_json FROM automation_runs WHERE id=? AND status IN ('draft','published')").bind(id).first<{article_id:string;candidate_json:string}>();
  if(!run?.article_id){
    try { run=await db.prepare("SELECT article_id, candidate_json FROM manual_generation_runs WHERE id=? AND status IN ('draft','published')").bind(id).first<{article_id:string;candidate_json:string}>(); } catch { /* Manual migration not installed. */ }
  }
  if(!run?.article_id) return {status:'no_article'};
  const source=JSON.parse(run.candidate_json)?.photo?.url;
  if(typeof source!=='string'||!officialPibCover(source)) return {status:'no_approved_cover'};
  // Insert only for the article created by this verified run, with the original source still selected.
  const result=await db.prepare("INSERT OR IGNORE INTO article_social_covers(article_id,source_url,mime_type,image_bytes,created_at) SELECT id,?,?,?,? FROM articles WHERE id=? AND cover_image=? AND status IN ('draft','published') AND is_demonstration=0")
    .bind(source,image.mime,image.bytes,now.toISOString(),run.article_id,source).run();
  return {status:Number(result.meta?.changes)===1?'cover_stored':'unchanged'};
}
export async function storedCoverResponse(db:D1Database|null, articleId:string, source:string):Promise<Response|null> {
  if(!db||!officialPibCover(source)) return null;
  try {
    const row=await db.prepare("SELECT mime_type,image_bytes FROM article_social_covers WHERE article_id=? AND source_url=?").bind(articleId,source).first<{mime_type:string;image_bytes:unknown}>();
    if(!row) return null;
    const raw=row.image_bytes;
    const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):ArrayBuffer.isView(raw)?new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength):Array.isArray(raw)?Uint8Array.from(raw):null;
    if(!bytes||bytes.length>MAX_STORED_COVER_BYTES||media(bytes)!==row.mime_type) return null;
    const buffer=new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return new Response(buffer,{headers:{'Content-Type':row.mime_type,'Cache-Control':'public, max-age=3600, s-maxage=86400','X-Content-Type-Options':'nosniff'}});
  } catch { return null; }
}
