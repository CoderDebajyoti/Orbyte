import { TECHNOLOGY_CATEGORIES } from '../../data/site.ts';
import { ARTICLE_SECTION_ORDER, type ArticleSections, type ImageSourceType } from '../../data/articles.ts';

export const PAGE_SIZE = 25;
export const MAX_SOURCES = 40;
export const MAX_FORM_BYTES = 180_000;
export const COVER_OPTIONS = [
  'none', 'generated', '/images/articles/featured-compute.svg', '/images/articles/ai-edge.svg',
  '/images/articles/robotics-drone.svg', '/images/articles/cybersecurity-grid.svg',
  '/images/articles/software-pipeline.svg', '/images/articles/cloud-topology.svg',
  '/images/articles/space-orbit.svg',
];
export const IMAGE_TYPES: ImageSourceType[] = ['ai-generated', 'official', 'licensed', 'editorial-illustration', 'other'];
export type PublicationSort = 'newest' | 'oldest';
export type ArticleKind = 'news' | 'github-update';
export type ArticleStatus = 'draft' | 'published' | 'archived';
export type SaveIntent = 'draft' | 'publish';
export interface AdminArticleRow {
  id: string; slug: string; title: string; subtitle: string | null; excerpt: string;
  category_slug: string; category_name: string; region_focus: string;
  status: ArticleStatus; article_kind: ArticleKind; featured: number; cover_image: string; cover_alt: string;
  image_source_type: string | null; image_attribution: string | null; sections_json: string;
  ai_assisted: number; is_demonstration: number; published_at: string | null;
  updated_at: string | null; created_at: string;
}
export interface SourceRow {
  id: string; title: string; publisher: string; url: string;
  published_at: string | null; display_date: string | null; verified: number; sort_order: number;
}
export interface SourceInput { title: string; publisher: string; url: string }
export interface ArticleForm {
  title: string; slug: string; subtitle: string; excerpt: string;
  categorySlug: string; region: string; kind: string; coverImage: string; coverAlt: string;
  imageType: string; imageAttribution: string; aiAssisted: boolean; featured: boolean;
  sections: Record<string,string>; sources: SourceInput[];
}
export interface AdminArticle { row: AdminArticleRow; sources: SourceRow[] }
export class ArticleValidationError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.name='ArticleValidationError'; this.status=status; }
}
const COLUMNS = 'id, slug, title, subtitle, excerpt, category_slug, category_name, region_focus, status, article_kind, featured, cover_image, cover_alt, image_source_type, image_attribution, sections_json, ai_assisted, is_demonstration, published_at, updated_at, created_at';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const emptyForm = (): ArticleForm => ({
  title:'', slug:'', subtitle:'', excerpt:'', categorySlug:TECHNOLOGY_CATEGORIES[0].slug,
  region:'India', kind:'news', coverImage:COVER_OPTIONS[0], coverAlt:'No cover image',
  imageType:'', imageAttribution:'', aiAssisted:true, featured:false,
  sections:Object.fromEntries(ARTICLE_SECTION_ORDER.map(s=>[s.key,''])), sources:[],
});

export function formForArticle(article: AdminArticle): ArticleForm {
  const row=article.row;
  let sections: Record<string,unknown>={};
  try { const p=JSON.parse(row.sections_json); if(p && typeof p==='object' && !Array.isArray(p)) sections=p; } catch {}
  return {
    title:row.title, slug:row.slug, subtitle:row.subtitle??'', excerpt:row.excerpt,
    categorySlug:row.category_slug === 'software-development' ? 'software-engineering' : row.category_slug,
    region:row.region_focus, kind:row.article_kind, coverImage:row.cover_image, coverAlt:row.cover_alt,
    imageType:row.image_source_type??'', imageAttribution:row.image_attribution??'',
    aiAssisted:row.ai_assisted===1, featured:row.featured===1,
    sections:Object.fromEntries(ARTICLE_SECTION_ORDER.map(s=>[s.key,Array.isArray(sections[s.key])?(sections[s.key] as unknown[]).filter((v):v is string=>typeof v==='string').join('\n\n'):''])),
    sources:article.sources.map(s=>({title:s.title,publisher:s.publisher,url:s.url})),
  };
}

export function readArticleForm(data: FormData): ArticleForm {
  const str=(key:string)=>{const value=data.get(key);return typeof value==='string'?value:'';};
  const values=(key:string)=>data.getAll(key).map(v=>typeof v==='string'?v:'');
  const names=values('source_title'), publishers=values('source_publisher'), urls=values('source_url');
  if (names.length!==publishers.length || names.length!==urls.length || names.length>MAX_SOURCES) {
    throw new ArticleValidationError('Invalid source rows.');
  }
  return {
    title:str('title'), slug:str('slug'), subtitle:str('subtitle'), excerpt:str('excerpt'),
    categorySlug:str('category'), region:str('region'), kind:str('article_kind')||'news', coverImage:str('cover_image'), coverAlt:str('cover_alt'),
    imageType:str('image_type'), imageAttribution:str('image_attribution'), aiAssisted:data.get('ai_assisted')==='1',
    featured:data.get('featured')==='1',
    sections:Object.fromEntries(ARTICLE_SECTION_ORDER.map(s=>[s.key,str('section_'+s.key)])),
    sources:names.map((title,i)=>({title,publisher:publishers[i],url:urls[i]})),
  };
}
export function getSaveIntent(data: FormData): SaveIntent {
  const intent=data.get('intent');
  if(intent!=='publish'&&intent!=='draft') throw new ArticleValidationError('Choose Save draft or Publish.');
  return intent;
}
export async function readEditorRequest(request: Request): Promise<FormData> {
  const type=request.headers.get('content-type')??'';
  if(!type.toLowerCase().startsWith('application/x-www-form-urlencoded')) throw new ArticleValidationError('Unsupported form submission.',415);
  const len=Number(request.headers.get('content-length')??0);
  if(len>MAX_FORM_BYTES) throw new ArticleValidationError('Article form is too large.',413);
  const body=await request.text();
  if(new TextEncoder().encode(body).length>MAX_FORM_BYTES) throw new ArticleValidationError('Article form is too large.',413);
  const data=new FormData();
  for(const [field,value] of new URLSearchParams(body)) data.append(field,value);
  return data;
}
function httpUrl(raw:string, httpsOnly=false): string | null {
  if (raw.length>2048 || /[\u0000-\u0020\u007f]/.test(raw))return null;
  try {const u=new URL(raw);return (httpsOnly?u.protocol==='https:':u.protocol==='https:'||u.protocol==='http:')&&!u.username&&!u.password&&u.hostname?u.href:null;} catch{return null;}
}
function limit(value:string,label:string,max:number,required=false):string {
  const clean=value.trim();
  if(required&&!clean)throw new ArticleValidationError(label+' is required.');
  if(clean.length>max)throw new ArticleValidationError(label+' is too long (maximum '+max+' characters).');
  return clean;
}
function validate(form:ArticleForm,intent:SaveIntent,existing?:AdminArticle) {
  const title=limit(form.title,'Title',160,true);
  const manualSlug=limit(form.slug,'Slug',120);
  let slug=existing?.row.slug ?? (manualSlug||title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120).replace(/-+$/,'')||'article-'+crypto.randomUUID().slice(0,8));
  if (!SLUG.test(slug)||slug.length>120) throw new ArticleValidationError('Use a lowercase slug with letters, numbers and single hyphens.');
  const excerpt=limit(form.excerpt,'Summary',500,true);
  if(excerpt.split(/\s+/u).length>50)throw new ArticleValidationError('Summary must contain at most 50 words.');
  const category=TECHNOLOGY_CATEGORIES.find(c=>c.slug===form.categorySlug);
  if(!category)throw new ArticleValidationError('Choose a technology category.');
  if(form.region!=='India'&&form.region!=='Global')throw new ArticleValidationError('Choose India or Global.');
  if(form.kind!=='news'&&form.kind!=='github-update')throw new ArticleValidationError('Choose a valid article type.');
  const cover=limit(form.coverImage,'Cover image',2048,true);
  if(!COVER_OPTIONS.includes(cover)&&!httpUrl(cover,true))throw new ArticleValidationError('Choose none, generated, or a valid HTTPS image URL.');
  const imageType=cover==='generated'?'editorial-illustration':form.imageType||null;
  if(imageType&&!IMAGE_TYPES.includes(imageType as ImageSourceType))throw new ArticleValidationError('Choose a valid image source type.');
  const sections:ArticleSections={};
  for(const def of ARTICLE_SECTION_ORDER){
    const value=limit(form.sections[def.key]??'',def.heading,8000);
    if(value)sections[def.key]=value.split(/\r?\n\s*\r?\n/u).map(p=>p.trim()).filter(Boolean);
  }
  if(intent==='publish'&&Object.keys(sections).length===0)throw new ArticleValidationError('Add at least one article section before publishing.');
  const sources=form.sources.filter(s=>s.title.trim()||s.publisher.trim()||s.url.trim()).map(s=>{
    const title=limit(s.title,'Source title',200,true),publisher=limit(s.publisher,'Source publisher',120,true);
    const url=httpUrl(s.url.trim());
    if(!url)throw new ArticleValidationError('Each source must have a valid HTTP or HTTPS URL.');
    return {title,publisher,url};
  });
  if(sources.length>MAX_SOURCES)throw new ArticleValidationError('Too many sources.');
  if(new Set(sources.map(s=>s.url)).size!==sources.length)throw new ArticleValidationError('Remove duplicate source URLs.');
  if(intent==='publish'&&!existing?.row.is_demonstration&&sources.length===0)throw new ArticleValidationError('Add at least one source before publishing.');
  return {title,slug,excerpt,category,region:form.region,cover,coverAlt:cover==='generated'?'Orbyte editorial graphic (not a photograph)':limit(form.coverAlt,'Cover alt text',240,true),
    subtitle:limit(form.subtitle,'Subtitle',240),imageType,imageAttribution:cover==='generated'?'Orbyte - original editorial graphic':limit(form.imageAttribution,'Image attribution',300),sections,sources};
}

export async function listAdminArticles(db:D1Database,status:ArticleStatus|'all'='all',page=1,sort:PublicationSort='newest') {
  const safePage=Math.max(1,Math.min(100000,Number.isSafeInteger(page)?page:1));
  const filter=status==='all'?'':'WHERE status = ?';
  const countQuery=db.prepare('SELECT COUNT(*) AS total FROM articles '+filter);
  const count=await (status==='all'?countQuery:countQuery.bind(status)).first<{total:number}>();
  const direction=sort==='oldest'?'ASC':'DESC';
  const rowsQuery=db.prepare('SELECT '+COLUMNS+' FROM articles '+filter+' ORDER BY (published_at IS NULL) ASC, julianday(COALESCE(published_at,created_at)) '+direction+', id '+direction+' LIMIT ? OFFSET ?');
  const offset=(safePage-1)*PAGE_SIZE;
  const rows=await (status==='all'?rowsQuery.bind(PAGE_SIZE,offset):rowsQuery.bind(status,PAGE_SIZE,offset)).all<AdminArticleRow>();
  return {rows:rows.results??[],total:Number(count?.total??0),page:safePage};
}
export async function getAdminArticle(db:D1Database,id:string):Promise<AdminArticle|null> {
  if(!/^[A-Za-z0-9_-]{1,100}$/.test(id))return null;
  const row=await db.prepare('SELECT '+COLUMNS+' FROM articles WHERE id=? LIMIT 1').bind(id).first<AdminArticleRow>();
  if(!row)return null;
  const sources=await db.prepare('SELECT id,title,publisher,url,published_at,display_date,verified,sort_order FROM article_sources WHERE article_id=? ORDER BY sort_order,id').bind(id).all<SourceRow>();
  return {row,sources:sources.results??[]};
}
export async function prepareAdminArticleSave(db:D1Database,form:ArticleForm,intent:SaveIntent,id?:string) {
  const existing=id?await getAdminArticle(db,id):null;
  if(id&&!existing)throw new ArticleValidationError('Article not found.',404);
  if(existing && existing.sources.length>MAX_SOURCES)throw new ArticleValidationError('This article has more sources than the editor supports. No changes were made.');
  const v=validate(form,intent,existing??undefined);
  const duplicate=await db.prepare('SELECT id FROM articles WHERE slug=? LIMIT 1').bind(v.slug).first<{id:string}>();
  if(duplicate&&duplicate.id!==id)throw new ArticleValidationError('That article slug already exists. Choose another.',409);
  const articleId=id??crypto.randomUUID();
  const now=new Date().toISOString(),status=intent==='publish'?'published':'draft';
  const published=existing?.row.published_at??(status==='published'?now:null);
  const values=[v.slug,v.title,v.subtitle||null,v.excerpt,v.category.slug,v.category.name,v.region,status,form.kind,
    form.featured?1:0,v.cover,v.coverAlt,v.imageType,v.imageAttribution||null,JSON.stringify(v.sections),
    form.aiAssisted?1:0,existing?.row.is_demonstration??0,published,now];
  const statement=existing
    ?db.prepare('UPDATE articles SET slug=?,title=?,subtitle=?,excerpt=?,category_slug=?,category_name=?,region_focus=?,status=?,article_kind=?,featured=?,cover_image=?,cover_alt=?,image_source_type=?,image_attribution=?,sections_json=?,ai_assisted=?,is_demonstration=?,published_at=?,updated_at=? WHERE id=?').bind(...values,articleId)
    :db.prepare('INSERT INTO articles (slug,title,subtitle,excerpt,category_slug,category_name,region_focus,status,article_kind,featured,cover_image,cover_alt,image_source_type,image_attribution,sections_json,ai_assisted,is_demonstration,published_at,updated_at,id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...values,articleId);
  const statements=[statement,db.prepare('DELETE FROM article_sources WHERE article_id=?').bind(articleId)];
  // A manually selected different cover must not leave an unused cached image.
  if(existing&&existing.row.cover_image!==v.cover)statements.push(db.prepare('DELETE FROM article_social_covers WHERE article_id=?').bind(articleId));
  for(const [i,s] of v.sources.entries()){
    const previous=existing?.sources.find(p=>p.title===s.title&&p.publisher===s.publisher&&httpUrl(p.url)===s.url);
    statements.push(db.prepare('INSERT INTO article_sources (id,article_id,title,publisher,url,published_at,display_date,verified,sort_order) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(previous?.id??crypto.randomUUID(),articleId,s.title,s.publisher,s.url,previous?.published_at??null,previous?.display_date??null,previous?.verified??0,i));
  }
  return {articleId,statements};
}
export async function saveAdminArticle(db:D1Database,form:ArticleForm,intent:SaveIntent,id?:string):Promise<string> {
  const {articleId,statements}=await prepareAdminArticleSave(db,form,intent,id);
  try{const results=await db.batch(statements);if(results.some(r=>!r.success))throw new Error('Article transaction failed.');}
  catch(error){if(error instanceof Error && /UNIQUE constraint failed: articles.slug/i.test(error.message))throw new ArticleValidationError('That article slug already exists.',409);throw error;}
  return articleId;
}
export async function archiveAdminArticle(db:D1Database,id:string):Promise<void>{
  if(!await getAdminArticle(db,id))throw new ArticleValidationError('Article not found.',404);
  await db.prepare("UPDATE articles SET status='archived',updated_at=? WHERE id=?").bind(new Date().toISOString(),id).run();
}


export async function deleteArchivedArticle(db:D1Database,id:string):Promise<void>{
  if(!/^[A-Za-z0-9_-]{1,100}$/.test(id))throw new ArticleValidationError('Article not found.',404);
  // D1 batches are atomic. Keep run history and quota reservations, but remove
  // their foreign-key references only if this exact article is still archived.
  const archived="EXISTS (SELECT 1 FROM articles WHERE id=? AND status='archived')";
  const results=await db.batch([
    db.prepare("UPDATE automation_runs SET article_id=NULL WHERE article_id=? AND "+archived).bind(id,id),
    db.prepare("UPDATE manual_generation_runs SET article_id=NULL WHERE article_id=? AND "+archived).bind(id,id),
    db.prepare("DELETE FROM articles WHERE id=? AND status='archived'").bind(id),
  ]);
  if(results.some(r=>!r.success))throw new Error('Article deletion transaction failed.');
  // Article sources and stored social covers cascade with the article.
  if(results[2]?.meta.changes!==1){
    const existing=await db.prepare('SELECT status FROM articles WHERE id=? LIMIT 1').bind(id).first<{status:ArticleStatus}>();
    throw new ArticleValidationError(existing?'Only archived articles can be permanently deleted.':'Article not found.',existing?409:404);
  }
}
