import { commonsCover, commonsAttribution, fetchSourceCover } from '../social-metadata.ts';
import { MAX_STORED_COVER_BYTES } from '../social-cover-storage.ts';
import { getAdminArticle, ArticleValidationError, type AdminArticleRow } from './articles.ts';

const topics:Record<string,string[]> = {
  'ai-machine-learning':['artificial intelligence','machine learning','graphics card','data center','computer laboratory'],
  'robotics-drones':['robotics laboratory','robot','drone'],
  cybersecurity:['cybersecurity','computer security','network equipment'],
  'cloud-devops':['data center','server racks','computer server'],
  'space-research':['spacecraft','space research','satellite'],
  'semiconductors-hardware':['semiconductor','microchip','computer hardware'],
  'software-engineering':['programmer workstation','computer programming','software development','computer workstation'],
  'startups-innovation':['technology conference','research laboratory','computer research'],
};
const terms=['Arduino','Raspberry Pi','Internet of things','NVIDIA','AMD','Intel','Cloudflare','Microsoft','Hugging Face','Google','NASA','ISRO','robot','drone','semiconductor','data center','machine learning','artificial intelligence','cybersecurity','computer programming','software development'];
const categories:Record<string,string>={'graphics card':'Graphics cards','computer laboratory':'Computer laboratories','data center':'Data centers','server racks':'Server rooms','computer server':'Servers (computing)','programmer workstation':'Computer workstations','computer programming':'Computer programming','software development':'Software development','computer workstation':'Computer workstations','artificial intelligence':'Artificial intelligence','machine learning':'Machine learning','computer research':'Computer laboratories','computer hardware':'Computer hardware','robotics laboratory':'Robotics laboratories','robot':'Robots','drone':'Civilian drones','cybersecurity':'Computer security','computer security':'Computer security','network equipment':'Network hardware','spacecraft':'Spacecraft','space research':'Space research','satellite':'Artificial satellites','semiconductor':'Semiconductors','microchip':'Integrated circuits','technology conference':'Technology conferences','research laboratory':'Laboratories','Arduino':'Arduino boards'};
const licenses:Record<string,string>={'CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/','CC BY 3.0':'https://creativecommons.org/licenses/by/3.0/','CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/','CC BY-SA 3.0':'https://creativecommons.org/licenses/by-sa/3.0/','CC0':'https://creativecommons.org/publicdomain/zero/1.0/'};
const rejected=/\b(?:ai.generated|artificially generated|generative ai image|midjourney|stable diffusion|dall.e|illustration|diagram|rendering|logo|icon|vector|infographic|screenshot|mockup|map|flag|poster|drawing|painting)\b/i;
const userAgent='Orbyte/1.0 (licensed editorial reference photos; https://orbyte.debajyoti-475.workers.dev/)';
export type Photo={url:string;alt:string;attribution:string;bytes:ArrayBuffer};
export type CoverSearchSubject=Pick<AdminArticleRow,'title'|'excerpt'|'category_slug'|'cover_image'>;
export class CoverSearchBusy extends Error { readonly retryAfter:number; constructor(retryAfter:number){super('Photo source is temporarily busy. Please wait before trying again.');this.retryAfter=retryAfter;} }
function busy(response:Response){if(response.status===429||response.status===503){const raw=response.headers.get('retry-after');const seconds=raw&&/^\d+$/.test(raw)?Number(raw):raw?Math.ceil((Date.parse(raw)-Date.now())/1000):5;throw new CoverSearchBusy(Math.min(300,Math.max(5,Number.isFinite(seconds)?seconds:5)));}}
function plain(v:unknown):string{return typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/\s+/g,' ').trim():'';}
function withoutTracking(raw:string):string {const url=new URL(raw);for(const key of [...url.searchParams.keys()])if(/^utm_|^fbclid$|^gclid$/i.test(key))url.searchParams.delete(key);return url.href;}
function fileName(url:string):string|null {const u=commonsCover(url);if(!u)return null;try{const p=u.pathname.split('/');return decodeURIComponent(p.includes('thumb')?p.at(-2)!:p.at(-1)!).replace(/ /g,'_');}catch{return null;}}
function queries(row:CoverSearchSubject){const evidence=(row.title+' '+row.excerpt).toLowerCase();const modelContext=row.category_slug==='ai-machine-learning'&&/\b(?:language models?|llm|slm|inference|model training|gpu)\b/.test(evidence);const base=modelContext?['data center','graphics card','server racks','computer server','machine learning']:(topics[row.category_slug]??topics['software-engineering']);return [...new Set([...(modelContext?[]:terms.filter(t=>evidence.includes(t.toLowerCase())).slice(0,2)),...base])].slice(0,5);}
function candidate(page:any,query:string,excluded:Set<string>){
  try{
    const info=page.imageinfo[0], meta=info.extmetadata;
    const val=(k:string)=>plain(meta[k]?.value);
    const title=String(page.title).replace(/^File:/,'');
    const subject=title+' '+val('ImageDescription'),label=subject+' '+val('Categories');
    if(info.mime!=='image/jpeg'||rejected.test(label)||/\b(?:cookies?|cupcakes?|cakes?|pastry|food|desserts?|birthday|costume)\b/i.test(subject)||!query.toLowerCase().split(' ').every(w=>{const normalized=label.toLowerCase().replace(/data[ -]?centre/g,'data center').replace(/datacenter/g,'data center');return normalized.includes(w);}))return null;
    if(/computer programming|software development|programmer workstation|computer workstation/.test(query)&&/\b(?:competition|finalist|team|ceremony|robotics|convention|award|conference)\b/i.test(subject))return null;
    if(!/photograph|photography|photos|camera/i.test(label)&&!(Array.isArray(info.metadata)&&info.metadata.some((x:any)=>['Make','Model','ExposureTime','FNumber'].includes(x?.name))))return null;
    const creator=val('Artist'),license=val('LicenseShortName'),licenseUrl=val('LicenseUrl').replace(/^http:/,'https:').replace(/\/deed(?:\.[a-z-]+)?\/?$/i,'/').replace(/\/*$/,'/');
    if(!creator||new TextEncoder().encode(creator).length>85||/https?:\/\/|unknown|anonymous/i.test(creator)||val('Restrictions')||val('NonFree')||(val('Attribution')&&val('Attribution')!==creator)||licenses[license]!==licenseUrl)return null;
    if(info.width<640||info.height<360||!(info.width/info.height>=.8&&info.width/info.height<=3))return null;
    const url=commonsCover(withoutTracking(info.thumburl))?.href, name=url&&fileName(url);
    if(!url||!name||excluded.has(name))return null;
    const src=new URL(withoutTracking(info.descriptionurl));
    if(decodeURIComponent(src.pathname.slice('/wiki/File:'.length)).replace(/ /g,'_')!==name)return null;
    const attribution=[creator,license,src.href,licenseUrl].join(' \u00b7 ');
    if(new TextEncoder().encode(attribution).length>300||!commonsAttribution(url,attribution))return null;
    return {url,alt:('Reference photograph: '+query+' - '+title.replace(/\.[^.]+$/,'').replace(/_/g,' ')).slice(0,180),attribution};
  }catch{return null;}
}
async function searchPages(params:Record<string,string>,fetcher:typeof fetch,signal:AbortSignal){
  const url=new URL('https://commons.wikimedia.org/w/api.php');
  url.search=new URLSearchParams({action:'query',...params,prop:'imageinfo',iiprop:'url|mime|size|extmetadata|metadata',iiurlwidth:'960',iiextmetadatalanguage:'en',format:'json',formatversion:'2',origin:'*'}).toString();
  const response=await fetcher(url.href,{headers:{Accept:'application/json','Api-User-Agent':userAgent},redirect:'manual',credentials:'omit',signal});
  busy(response);
  if(!response.ok||!response.body||Number(response.headers.get('content-length')??0)>1_500_000)return [];
  const reader=response.body.getReader(), decoder=new TextDecoder();let body='',size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_500_000){await reader.cancel();return [];}body+=decoder.decode(value,{stream:true});}
  const data=JSON.parse(body+decoder.decode());return Array.isArray(data?.query?.pages)?data.query.pages:[];
}
export async function findReplacement(row:CoverSearchSubject,previous:string[]=[],fetcher:typeof fetch=fetch):Promise<Photo|null>{
  const excluded=new Set([row.cover_image,...previous].map(fileName).filter((s):s is string=>!!s));
  const qs=queries(row), attempts=qs.flatMap(q=>[{query:q,params:{generator:'search',gsrsearch:q+' filetype:bitmap',gsrnamespace:'6',gsrlimit:'30'} as Record<string,string>},...(categories[q]?[{query:q,params:{generator:'categorymembers',gcmtitle:'Category:'+categories[q],gcmtype:'file',gcmlimit:'40'}}]:[])]);
  const deadline=Date.now()+30000;
  for(const attempt of attempts.slice(0,8)){
    if(Date.now()>=deadline)break;
    try{
      const pages=await searchPages(attempt.params,fetcher,AbortSignal.timeout(Math.max(1,Math.min(5000,deadline-Date.now()))));
      for(const p of pages){
        const picked=candidate(p,attempt.query,excluded);if(!picked)continue;
        if(Date.now()>=deadline)break;
        // Each image request is bounded and comes only from a validated upload host.
        excluded.add(fileName(picked.url)!);
        let throttled:CoverSearchBusy|undefined;
        const img=await fetchSourceCover(picked.url,async(input,init)=>{const response=await fetcher(input,{...init,credentials:'omit',signal:AbortSignal.timeout(Math.max(1,Math.min(4500,deadline-Date.now())))});try{busy(response);}catch(e){if(e instanceof CoverSearchBusy)throttled=e;throw e;}return response;});
        if(throttled)throw throttled;
        if(!img||img.headers.get('content-type')!=='image/jpeg')continue;
        const bytes=await img.arrayBuffer();if(bytes.byteLength>MAX_STORED_COVER_BYTES)continue;
        return {...picked,bytes};
      }
    }catch(e){if(e instanceof CoverSearchBusy)throw e;/* Try another relevant query; keep the existing cover on failure. */}
  }
  return null;
}
export async function regenerateArticleCover(db:D1Database,id:string,previous:string[]=[],find:typeof findReplacement=findReplacement){
  const article=await getAdminArticle(db,id);
  if(!article)throw new ArticleValidationError('Article not found.',404);
  const old=article.row;
  if(old.status==='archived'||old.is_demonstration)throw new ArticleValidationError('Cover replacement is available only for active, real articles.',409);
  const photo=await find(old,previous);
  if(!photo)return null;
  const b=new Uint8Array(photo.bytes);
  const credit=commonsAttribution(photo.url,photo.attribution);
  let sameSource=false;
  try {sameSource=!!credit&&decodeURIComponent(new URL(credit.source).pathname.slice('/wiki/File:'.length)).replace(/ /g,'_')===fileName(photo.url);}catch{}
  if(!credit||!sameSource||!credit.creator||new TextEncoder().encode(credit.creator).length>85||/https?:\/\/|unknown|anonymous/i.test(credit.creator)||licenses[credit.license]!==credit.licenseUrl||new TextEncoder().encode(photo.attribution).length>300||!photo.alt.startsWith('Reference photograph: ')||photo.alt.length>180||fileName(photo.url)===fileName(old.cover_image)||b.length<3||b.length>MAX_STORED_COVER_BYTES||b[0]!==255||b[1]!==216||b[2]!==255)throw new ArticleValidationError('No suitable alternative cover was found.',409);
  const now=new Date().toISOString();
  const where="id=? AND cover_image=? AND updated_at IS ? AND status=? AND is_demonstration=0";
  const args=[id,old.cover_image,old.updated_at,old.status];
  // Both statements operate in one atomic D1 batch. Each article has one BLOB.
  // A concurrent edit, archive, or other replacement makes both no-ops.
  const results=await db.batch([
    db.prepare("INSERT INTO article_social_covers(article_id,source_url,mime_type,image_bytes,created_at) SELECT id,?,'image/jpeg',?,? FROM articles WHERE "+where+" ON CONFLICT(article_id) DO UPDATE SET source_url=excluded.source_url,mime_type=excluded.mime_type,image_bytes=excluded.image_bytes,created_at=excluded.created_at").bind(photo.url,photo.bytes,now,...args),
    db.prepare("UPDATE articles SET cover_image=?,cover_alt=?,image_source_type='licensed',image_attribution=?,updated_at=? WHERE "+where).bind(photo.url,photo.alt,photo.attribution,now,...args)
  ]);
  if(results.some(r=>!r.success))throw new Error('Cover transaction failed.');
  if(results[0]?.meta.changes!==1||results[1]?.meta.changes!==1)throw new ArticleValidationError('Article changed while searching. Refresh and try again.',409);
  return {coverImage:photo.url,coverAlt:photo.alt,imageType:'licensed',imageAttribution:photo.attribution,updatedAt:now};
}
