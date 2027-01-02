import { commonsCover } from '../social-metadata.ts';
import { TECHNOLOGY_CATEGORIES } from '../../data/site.ts';
import { ARTICLE_SECTION_ORDER } from '../../data/articles.ts';
import { emptyForm, prepareAdminArticleSave, MAX_SOURCES, type ArticleForm } from './articles.ts';

// Reserve conservatively per attempt, retaining half of the 10,000 free daily
// allowance for other account usage. Limits count failed attempts as well.
export const DAILY_NEURONS = 900;
export const MAX_DAILY_RESERVED_NEURONS = 4500;
export const MAX_DAILY_ATTEMPTS = Math.floor(MAX_DAILY_RESERVED_NEURONS / DAILY_NEURONS);
// A UTC quota day can intersect two IST days. Leave additional headroom.
export const MAX_UTC_RESERVED_NEURONS = 9000;
export const MAX_UTC_ATTEMPTS = Math.floor(MAX_UTC_RESERVED_NEURONS / DAILY_NEURONS);
export function quotaCount(column:'day_ist'|'day_utc', includeManual=true){
  return "(SELECT COUNT(*) FROM automation_runs WHERE "+column+"=?)"+(includeManual?"+(SELECT COUNT(*) FROM manual_generation_runs WHERE "+column+"=?)":"");
}
function quotaReserved(column:'day_ist'|'day_utc',includeManual=true){
  return "(SELECT COALESCE(SUM(reserved_neurons),0) FROM automation_runs WHERE "+column+"=?)"+(includeManual?"+(SELECT COALESCE(SUM(reserved_neurons),0) FROM manual_generation_runs WHERE "+column+"=?)":"");
}
export function quotaWhere(includeManual=true){
  return "("+quotaCount('day_ist',includeManual)+")<? AND ("+quotaCount('day_utc',includeManual)+")<? AND ("+quotaReserved('day_ist',includeManual)+")+?<=? AND ("+quotaReserved('day_utc',includeManual)+")+?<=?";
}
export function quotaArgs(keys:{day:string;utc:string},includeManual=true,reservation=DAILY_NEURONS){
  const ist=[keys.day,...(includeManual?[keys.day]:[])],utc=[keys.utc,...(includeManual?[keys.utc]:[])];
  return [...ist,MAX_DAILY_ATTEMPTS,...utc,MAX_UTC_ATTEMPTS,...ist,reservation,MAX_DAILY_RESERVED_NEURONS,...utc,reservation,MAX_UTC_RESERVED_NEURONS];
}
// Jan 1 was already reported through 02:30 IST. Keep that boundary for the
// Jan 5 transition, then use midnight consistently for future digests.
export function digestCutoff(localDay:Date){
  const day=new Date(localDay);
  day.setUTCHours(0,0,0,0);
  if(day.toISOString().slice(0,10)<'2027-01-05')day.setUTCHours(2,30,0,0);
  return day.getTime()-330*60000;
}
export const MAX_AI_CALLS = 2;
export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
export type AutomationMode = 'off'|'draft'|'publish';
type Kind = 'news'|'github-update';
type OfficialCover = { url:string; alt:string };
type CommitRef = { title:string; url:string; publishedAt:string };
export type Candidate = { commits?:CommitRef[]; periodStart?:string; periodEnd?:string; photo?:OfficialCover; kind:Kind; title:string; publisher:string; url:string; publishedAt:string; region:'India'|'Global'; categorySlug:string; evidence:string };
type Run = {
  id:string; day_ist:string; day_utc:string; week_ist:string; kind:Kind; mode:'draft'|'publish';
  status:string; source_url:string; title_key:string; candidate_json:string; reserved_neurons:number;
  article_id:string|null; error_code:string|null; started_at:string; finished_at:string|null;
};
export class AutomationError extends Error {
  readonly code:string; readonly status:number; constructor(code:string,status=400){super(code);this.code=code;this.status=status;}
}
const fail=(code:string,status=400):never=>{throw new AutomationError(code,status);};
const isObject=(x:unknown):x is Record<string,unknown>=>Boolean(x)&&typeof x==='object'&&!Array.isArray(x);
const encoder=new TextEncoder();
const text=(x:unknown,max:number,min=1):string=>{
  if(typeof x!=='string')return fail('invalid_data');
  const s=x.trim();
  if(s.length<min||encoder.encode(s).length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(s))return fail('invalid_data');
  return s;
};
const clean=(s:string)=>s.replace(/\s+/gu,' ').trim();
const HOSTS:Record<string,string>={'pib.gov.in':'Press Information Bureau','www.pib.gov.in':'Press Information Bureau','github.blog':'GitHub Blog','blog.cloudflare.com':'Cloudflare Blog','huggingface.co':'Hugging Face','devblogs.microsoft.com':'Microsoft Developer Blogs','www.nasa.gov':'NASA','nasa.gov':'NASA','arxiv.org':'arXiv (preprint)','www.arxiv.org':'arXiv (preprint)', 'www.cisa.gov':'CISA','cisa.gov':'CISA','www.nist.gov':'NIST','nist.gov':'NIST','www.ncsc.gov.uk':'UK NCSC','ncsc.gov.uk':'UK NCSC','blog.talosintelligence.com':'Cisco Talos','blog.mozilla.org':'Mozilla Security','security.googleblog.com':'Google Security Blog','blog.python.org':'Python Software Foundation','aws.amazon.com':'AWS News Blog','kubernetes.io':'Kubernetes Blog','www.cncf.io':'CNCF','cncf.io':'CNCF','blogs.nvidia.com':'NVIDIA Blog','www.esa.int':'ESA','esa.int':'ESA','news.mit.edu':'MIT News','www.ycombinator.com':'Y Combinator','ycombinator.com':'Y Combinator'};
export function clockKeys(now:Date){
  const local=new Date(now.getTime()+330*60000);
  const day=local.toISOString().slice(0,10);
  const weekday=local.getUTCDay();
  const monday=new Date(local);monday.setUTCDate(monday.getUTCDate()-((weekday+6)%7));
  return {day,utc:now.toISOString().slice(0,10),week:monday.toISOString().slice(0,10),commitDay:weekday===2||weekday===5};
}
export function normalizeSource(raw:string,kind:Kind){
  let u:URL;
  try{u=new URL(raw);}catch{return fail('invalid_source');}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return fail('invalid_source');
  if(kind==='github-update'){
    if(u.hostname!=='github.com'||!/^\/CoderDebajyoti\/[A-Za-z0-9_.-]+\/commit\/[a-f0-9]{40}$/i.test(u.pathname)||u.search)return fail('invalid_source');
    return u.href;
  }
  if(!HOSTS[u.hostname]||u.pathname==='/')return fail('invalid_source');
  if((u.hostname==='arxiv.org'||u.hostname==='www.arxiv.org')&&!u.pathname.startsWith('/abs/'))return fail('invalid_source');
  if(u.hostname==='huggingface.co'&&!u.pathname.startsWith('/blog/'))return fail('invalid_source');
  if(u.hostname==='aws.amazon.com'&&!u.pathname.startsWith('/blogs/aws/'))return fail('invalid_source');
  if(u.hostname==='kubernetes.io'&&!u.pathname.startsWith('/blog/'))return fail('invalid_source');
  if(u.hostname==='blog.mozilla.org'&&!u.pathname.startsWith('/security/'))return fail('invalid_source');
  if(['www.ycombinator.com','ycombinator.com'].includes(u.hostname)&&!u.pathname.startsWith('/blog/'))return fail('invalid_source');
  for(const key of [...u.searchParams.keys()])if(/^utm_|^fbclid$|^gclid$/i.test(key))u.searchParams.delete(key);
  u.searchParams.sort();
  return u.href;
}
export function titleKey(s:string){return s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
export function similar(a:string,b:string){
  if(a===b)return true;
  const aa=new Set(a.split(' ').filter(s=>s.length>2)),bb=new Set(b.split(' ').filter(s=>s.length>2));
  const intersection=[...aa].filter(s=>bb.has(s)).length;
  return aa.size>=5&&bb.size>=5&&intersection/Math.max(aa.size,bb.size)>=.85;
}
// Avoid closely overlapping news topics within a rolling 72-hour window,
// without blocking a whole category or requiring another AI request.
const TOPIC_STOP=new Set('the and for from with into about that this what when where why how new latest update updates announces announced announcement launch launches launched release releases released introduces introduced report reports research study preprint paper technology tech software artificial intelligence machine learning ai security cloud cybersecurity development developers developer system systems model models platform platforms tool tools solution solutions work working now today next first'.split(' '));
function topicTerms(title:string){
  return new Set(titleKey(title).split(' ').filter(t=>t.length>=3&&!TOPIC_STOP.has(t)).map(t=>t.length>5&&t.endsWith('s')?t.slice(0,-1):t));
}
export function similarRecentTopic(a:string,b:string){
  if(similar(titleKey(a),titleKey(b)))return true;
  const aa=topicTerms(a),bb=topicTerms(b);
  const shared=[...aa].filter(t=>bb.has(t)).length,min=Math.min(aa.size,bb.size),max=Math.max(aa.size,bb.size);
  return shared>=2&&min>0&&(shared>=3||min===shared)&&shared/min>=.75&&shared/max>=.55;
}
export async function recentNewsTopics(db:D1Database,now:Date){
  const cutoff=new Date(now.getTime()-72*60*60*1000).toISOString();
  const rows=(await db.prepare("SELECT a.title AS article_title,s.title AS source_title FROM articles a LEFT JOIN article_sources s ON s.article_id=a.id WHERE a.article_kind='news' AND a.is_demonstration=0 AND a.slug NOT LIKE 'local-review-%' AND datetime(COALESCE(a.published_at,a.created_at))>=datetime(?) ORDER BY COALESCE(a.published_at,a.created_at) DESC LIMIT 100").bind(cutoff).all<{article_title:string;source_title:string|null}>()).results??[];
  return [...new Set(rows.flatMap(r=>[r.article_title,...(r.source_title?[r.source_title]:[])]))];
}
function pibCover(value:unknown):OfficialCover|undefined {
  if (!isObject(value)||typeof value.url!=='string'||typeof value.alt!=='string')return undefined;
  try {
    const u=new URL(value.url);
    const alt=clean(value.alt);
    if (u.protocol!=='https:'||!['static.pib.gov.in','www.pib.gov.in','pib.gov.in'].includes(u.hostname)||u.username||u.password||u.port||u.search||u.hash||
        !/^\/WriteReadData\/.*\.(?:jpe?g|png|webp)$/i.test(u.pathname)||u.href.length>2048||
        alt.length<15||alt.length>180||/https?:\/\/|third.party|copyright|stock photo|illustration|logo/i.test(alt))return undefined;
    return {url:u.href,alt};
  } catch {return undefined;}
}
export function candidate(value:unknown,now:Date,manualWindow?:{start:number;end:number}):Candidate{
  if(!isObject(value))return fail('invalid_candidate');
  const kind=value.kind;
  if(kind!=='news'&&kind!=='github-update')return fail('invalid_candidate');
  const title=text(value.title,200,8),url=normalizeSource(text(value.url,2048),kind);
  const dt=new Date(text(value.publishedAt,40));
  const age=now.getTime()-dt.getTime(),maxAge=kind==='news'?72:168;
  if(!Number.isFinite(age)||age< -300000||age>maxAge*3600000)return fail('stale_source');
  const categorySlug=text(value.categorySlug,80);
  if(!TECHNOLOGY_CATEGORIES.some(c=>c.slug===categorySlug))return fail('invalid_category');
  let digest:Pick<Candidate,'commits'|'periodStart'|'periodEnd'>={};
  if(value.commits!==undefined){
    if(kind!=='github-update'||!Array.isArray(value.commits)||value.commits.length<1||value.commits.length>MAX_SOURCES)return fail('invalid_candidate');
    const local=new Date(now.getTime()+330*60000), weekday=local.getUTCDay();
    if(!manualWindow&&weekday!==2&&weekday!==5)return fail('invalid_candidate');
    const previous=new Date(local);previous.setUTCDate(previous.getUTCDate()-(weekday===2?4:3));
    const end=manualWindow?.end??digestCutoff(local),start=manualWindow?.start??digestCutoff(previous);
    if(Date.parse(text(value.periodStart,40))!==start||Date.parse(text(value.periodEnd,40))!==end||now.getTime()<end)return fail('invalid_candidate');
    const commits:CommitRef[]=value.commits.map((r)=>{
      if(!isObject(r))return fail('invalid_candidate');
      const t=Date.parse(text(r.publishedAt,40));
      if(!Number.isFinite(t)||t<start||t>=end)return fail('stale_source');
      return {title:clean(text(r.title,200,8)),url:normalizeSource(text(r.url,2048),kind),publishedAt:new Date(t).toISOString()};
    });
    if(new Set(commits.map(c=>c.url)).size!==commits.length||!commits.some(c=>c.url===url&&Date.parse(c.publishedAt)===dt.getTime()))return fail('invalid_candidate');
    if(dt.getTime()!==Math.max(...commits.map(c=>Date.parse(c.publishedAt))))return fail('invalid_candidate');
    const day=(t:number)=>new Date(t+330*60000).toISOString().slice(0,10);
    if(title!=='Build digest: '+day(start)+' to '+day(end))return fail('invalid_candidate');
    digest={commits,periodStart:new Date(start).toISOString(),periodEnd:new Date(end).toISOString()};
  }
  const host=new URL(url).hostname;
  const region=kind==='github-update'||host.endsWith('pib.gov.in')?'India':'Global';
  return {...digest,photo:host.endsWith('pib.gov.in')&&kind==='news'?pibCover(value.photo):undefined,kind,title,url,publisher:kind==='github-update'?'GitHub':HOSTS[host],publishedAt:dt.toISOString(),region,categorySlug,evidence:clean(text(value.evidence,digest.commits?7800:4500,160))};
}
export async function getAutomationMode(db:D1Database):Promise<AutomationMode>{
  const row=await db.prepare('SELECT mode FROM automation_settings WHERE id=1').first<{mode:AutomationMode}>();
  return row?.mode==='draft'||row?.mode==='publish'?row.mode:'off';
}
export async function setAutomationMode(db:D1Database,mode:unknown){
  if(mode!=='off'&&mode!=='draft'&&mode!=='publish')return fail('invalid_mode');
  await db.prepare('UPDATE automation_settings SET mode=?,updated_at=? WHERE id=1').bind(mode,new Date().toISOString()).run();
}
export async function getAutomationHistory(db:D1Database){
  return (await db.prepare('SELECT id,day_ist,kind,status,reserved_neurons,article_id,error_code,started_at,finished_at FROM automation_runs ORDER BY started_at DESC LIMIT 20').all<Omit<Run,'candidate_json'|'title_key'|'source_url'|'mode'|'day_utc'|'week_ist'>>()).results??[];
}
/** Prefer AI and computer-science coverage before general communications news. */
export function editorialPriority(c: Candidate): number {
  if (c.kind === 'github-update') return 0;
  if (/\btelecom(?:munications?)?\b|\bbroadband\b|\b5g\b|\b6g\b|\btele-density\b/i.test(c.title) &&
      !/\bartificial intelligence\b|\bai\b|\bmachine learning\b|\bsoftware\b|\bcybersecurity\b/i.test(c.title)) return 6;
  return ({'ai-machine-learning':1,'software-engineering':2,'cybersecurity':2,'cloud-devops':3,
    'semiconductors-hardware':4,'robotics-drones':4} as Record<string,number>)[c.categorySlug] ?? 5;
}
export async function reserveAutomation(db:D1Database,raw:unknown,now=new Date()){
  const mode=await getAutomationMode(db);
  if(mode==='off')return {status:'disabled'} as const;
  const keys=clockKeys(now);
  if(await db.prepare('SELECT id FROM automation_runs WHERE day_ist=? LIMIT 1').bind(keys.day).first())return {status:'already_attempted'} as const;
  const manualTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='manual_generation_runs'").first();
  const includeManual=Boolean(manualTable);
  const allowed=await db.prepare("SELECT 1 AS ok WHERE "+quotaWhere(includeManual)).bind(...quotaArgs(keys,includeManual)).first();
  if(!allowed)return {status:'daily_limit'} as const;
  if(!Array.isArray(raw)||raw.length>16)return fail('invalid_candidates');
  const candidates:Candidate[]=[];
  for(const v of raw){try{candidates.push(candidate(v,now));}catch(e){if(!(e instanceof AutomationError))throw e;}}
  candidates.sort((a,b)=>{
    const priority=(c:Candidate)=>c.kind==='github-update'&&!keys.commitDay?99:editorialPriority(c);
    const region=(c:Candidate)=>c.region==='India'?0:c.publisher==='arXiv (preprint)'?2:1;
    return priority(a)-priority(b)||region(a)-region(b)||b.publishedAt.localeCompare(a.publishedAt);
  });
  const oldTitles=(await db.prepare("SELECT title FROM articles WHERE is_demonstration=0 ORDER BY COALESCE(published_at,created_at) DESC LIMIT 100").all<{title:string}>()).results??[];
  const recent=await recentNewsTopics(db,now);
  for(const c of candidates){
    if(c.kind==='github-update'&&!keys.commitDay)continue;
    if(c.kind==='news'&&recent.some(t=>similarRecentTopic(t,c.title)))continue;
    if(oldTitles.some(r=>similar(titleKey(r.title),titleKey(c.title))))continue;
    const id=crypto.randomUUID(),title=titleKey(c.title),retryAfter=new Date(now.getTime()-24*60*60*1000).toISOString();
    const result=await db.prepare(
      "INSERT OR IGNORE INTO automation_runs(id,day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,started_at) "+
      "SELECT ?,?,?,?,?,?,'reserved',?,?,?,?,? WHERE (SELECT mode FROM automation_settings WHERE id=1)=? "+
      "AND NOT EXISTS (SELECT 1 FROM article_sources WHERE url=?) "+
      "AND NOT EXISTS (SELECT 1 FROM automation_runs WHERE (source_url=? OR title_key=?) AND (status IN ('reserved','draft','published') OR (?='news' AND status='failed' AND error_code='verification_failed' AND started_at>=?))) "+
      (includeManual?"AND (?!='news' OR NOT EXISTS (SELECT 1 FROM manual_generation_runs WHERE (source_url=? OR title_key=?) AND (status IN ('reserved','draft') OR (status='failed' AND error_code='verification_failed' AND requested_at>=?)))) ":"")+
      "AND (?!='github-update' OR (SELECT COUNT(*) FROM automation_runs WHERE week_ist=? AND kind='github-update' AND status!='failed')<2)" + " AND "+quotaWhere(includeManual)
    ).bind(id,keys.day,keys.utc,keys.week,c.kind,mode,c.url,title,JSON.stringify(c),DAILY_NEURONS,now.toISOString(),mode,c.url,c.url,title,c.kind,retryAfter,...(includeManual?[c.kind,c.url,title,retryAfter]:[]),c.kind,keys.week,...quotaArgs(keys,includeManual)).run();
    if(Number(result.meta?.changes)===1)return {status:'reserved',id,mode,candidate:c,budget:DAILY_NEURONS,model:MODEL,maxCalls:MAX_AI_CALLS} as const;
  }
  return {status:'no_fresh_source',mode} as const;
}
const PHOTO_LICENSES:Record<string,string>={
  'CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0':'https://creativecommons.org/licenses/by/3.0/',
  'CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC BY-SA 3.0':'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC0':'https://creativecommons.org/publicdomain/zero/1.0/',
};
function photoFields(c:Candidate,raw:unknown):Pick<ArticleForm,'coverImage'|'coverAlt'|'imageType'|'imageAttribution'>{
  if(c.photo)return {coverImage:c.photo.url,coverAlt:c.photo.alt,imageType:'official',imageAttribution:'Image: Press Information Bureau (original release)'};
  const none={coverImage:'none',coverAlt:'No cover image',imageType:'',imageAttribution:''};
  const v=isObject(raw)?raw.coverPhoto:undefined;
  if(!isObject(v))return none;
  try{
    const photo=commonsCover(text(v.url,2048)),source=new URL(text(v.source,2048)),creator=clean(text(v.creator,85)),alt=text(v.alt,180);
    const license=text(v.license,30),licenseUrl=text(v.licenseUrl,100);
    if(!photo||source.protocol!=='https:'||source.hostname!=='commons.wikimedia.org'||source.username||source.password||source.port||source.search||source.hash||!source.pathname.startsWith('/wiki/File:')||PHOTO_LICENSES[license]!==licenseUrl||!alt.startsWith('Reference photograph: '))return none;
    const path=photo.pathname.split('/');
    const imageName=decodeURIComponent(path.includes('thumb')?path.at(-2)!:path.at(-1)!);
    const fileName=decodeURIComponent(source.pathname.slice('/wiki/File:'.length));
    if(imageName.replace(/ /g,'_')!==fileName.replace(/ /g,'_'))return none;
    const attribution=creator+' · '+license+' · '+source.href+' · '+licenseUrl;
    if(encoder.encode(attribution).length>300)return none;
    return {coverImage:photo.href,coverAlt:alt,imageType:'licensed',imageAttribution:attribution};
  }catch{return none;}
}
export function validatedArticle(raw:unknown,c:Candidate,day:string):ArticleForm{
  // Digests can be rendered from the validated public commit metadata by Orbyte itself.
  // No model-generated claims are admitted on this path and no AI verification is bypassed.
  if(isObject(raw)&&raw.format==='commit-metadata'&&c.commits?.length){
    const groups=new Map<string,string[]>();
    for(const ref of c.commits){
      const name=new URL(ref.url).pathname.split('/')[2];
      const message=ref.title.startsWith(name+': ')?ref.title.slice(name.length+2):ref.title;
      const lines=groups.get(name)??[];lines.push('- '+message);groups.set(name,lines);
    }
    const dateFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'});
    const start=dateFormat.format(new Date(c.periodStart??'')),end=dateFormat.format(new Date(c.periodEnd??''));
    const range=start+' to '+end;
    const title='My build update: '+range;
    const projects=[...groups.keys()];
    const projectSummary=projects.length<=4&&projects.join(', ').length<160?' on '+projects.join(', '):' across '+groups.size+' public repositories';
    const excerpt='Between '+start+' and '+end+', I worked'+projectSummary+'. Here are my '+c.commits.length+' public commits and the work behind them. Explore my projects through the GitHub links.';
    const sections={introduction:'From '+start+' to '+end+' (IST reporting window), I worked across '+groups.size+' public repositories and recorded '+c.commits.length+' qualifying commits. Here is a project-by-project look at what I worked on.',development:[...groups].map(([name,lines])=>name+' | '+lines.length+' commits\nI worked on the following changes:\n'+lines.join('\n')).join('\n\n'),conclusion:'You can explore my work, see the code and review the individual changes through the GitHub commit links below. Thanks for following my development journey. This update reflects my public commit records, not independently verified deployment or performance claims.'};
    return {...emptyForm(),featured:true,title,slug:'daily-'+day+'-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-+$/,''),excerpt,kind:c.kind,categorySlug:c.categorySlug,region:c.region,...photoFields(c,raw),aiAssisted:false,sections,sources:c.commits.map(ref=>({title:ref.title,publisher:'GitHub',url:ref.url}))};
  }
  if(!isObject(raw)||raw.verified!==true||!Array.isArray(raw.paragraphs)||raw.paragraphs.length<2||raw.paragraphs.length>5)return fail('verification_failed');
  const generatedTitle=text(raw.title,160,12),title=c.commits?c.title:generatedTitle,excerpt=text(raw.summary,500,35);
  if(excerpt.split(/\s+/u).length>50||/https?:\/\//i.test(generatedTitle+' '+excerpt))return fail('verification_failed');
  const sections:Record<string,string>={};
  for(const p of raw.paragraphs){
    if(!isObject(p))return fail('verification_failed');
    const section=text(p.section,40);
    if(!ARTICLE_SECTION_ORDER.some(s=>s.key===section))return fail('verification_failed');
    const prose=text(p.text,1400,60),quote=clean(text(p.evidence,900,18));
    if(!c.evidence.includes(quote)||clean(prose)===quote||/https?:\/\//i.test(prose))return fail('verification_failed');
    sections[section]=[sections[section],prose].filter(Boolean).join('\n\n');
  }
  if(c.publisher==='arXiv (preprint)'&&!/preprint/i.test(title+' '+excerpt+' '+Object.values(sections).join(' ')))return fail('verification_failed');
  if(c.commits){
    // Every verified public commit is retained even if the AI summary is selective.
    const byRepo=new Map<string,string[]>();
    for(const commit of c.commits){
      const repo=new URL(commit.url).pathname.split('/')[2];
      const message=commit.title.startsWith(repo+': ')?commit.title.slice(repo.length+2):commit.title;
      const items=byRepo.get(repo)??[];items.push('- '+message);byRepo.set(repo,items);
    }
    const listing=[...byRepo].map(([repo,items])=>repo+'\n'+items.join('\n')).join('\n\n');
    sections.technicalExplanation=[sections.technicalExplanation,'Public commit log (commit messages, grouped by project):',listing].filter(Boolean).join('\n\n');
  }
  const slugPart=title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')||'dispatch';
  return {...emptyForm(),featured:true,title,slug:'daily-'+day+'-'+slugPart,excerpt,kind:c.kind,categorySlug:c.categorySlug,region:c.region,...photoFields(c,raw),aiAssisted:true,sections,sources:c.commits?c.commits.map(ref=>({title:ref.title,publisher:"GitHub",url:ref.url})):[{title:c.title,publisher:c.publisher,url:c.url}]};
}
export async function completeAutomation(db:D1Database,id:string,raw:unknown,now=new Date()){
  const run=await db.prepare('SELECT * FROM automation_runs WHERE id=?').bind(id).first<Run>();
  if(!run||run.status!=='reserved')return fail('run_unavailable',409);
  if(run.day_ist!==clockKeys(now).day||run.day_utc!==clockKeys(now).utc)return fail('run_expired',409);
  const mode=await getAutomationMode(db);
  if(mode==='off')return fail('automation_disabled',409);
  const resultMode=run.mode==='publish'&&mode==='publish'?'publish':'draft';
  const c=JSON.parse(run.candidate_json) as Candidate;
  const form=validatedArticle(raw,c,run.day_ist);
  const existing=(await db.prepare("SELECT title FROM articles WHERE is_demonstration=0 ORDER BY COALESCE(published_at,created_at) DESC LIMIT 100").all<{title:string}>()).results??[];
  if(existing.some(a=>similar(titleKey(a.title),titleKey(form.title))))return fail('duplicate_article',409);
  const save=await prepareAdminArticleSave(db,form,resultMode);
  const status=resultMode==='publish'?'published':'draft';
  const guard=db.prepare(
    "UPDATE automation_runs SET status=CASE WHEN status='reserved' AND (SELECT mode FROM automation_settings WHERE id=1)=? "+
    "AND NOT EXISTS (SELECT 1 FROM article_sources WHERE url=? AND article_id<>?) THEN ? ELSE 'invalid' END, article_id=?,finished_at=?,error_code=NULL WHERE id=?"
  ).bind(mode,c.url,save.articleId,status,save.articleId,now.toISOString(),id);
  const refs=c.commits??[{url:c.url,publishedAt:c.publishedAt}];
  const sourceDate=db.prepare("UPDATE article_sources SET published_at=(SELECT json_extract(value,'$.publishedAt') FROM json_each(?) WHERE json_extract(value,'$.url')=article_sources.url), verified=1 WHERE article_id=? AND url IN (SELECT json_extract(value,'$.url') FROM json_each(?))").bind(JSON.stringify(refs),save.articleId,JSON.stringify(refs));
  const results=await db.batch([...save.statements,sourceDate,guard]);
  if(results.some(r=>!r.success)||Number(results.at(-1)?.meta?.changes)!==1)return fail('publication_failed',409);
  return {status,articleId:save.articleId,slug:form.slug,title:form.title};
}
const ERRORS=new Set(['quota','source_unavailable','generation_failed','verification_failed','publication_failed','configuration','timeout']);
export async function failAutomation(db:D1Database,id:string,reason:unknown,now=new Date()){
  const error=typeof reason==='string'&&ERRORS.has(reason)?reason:'generation_failed';
  await db.prepare("UPDATE automation_runs SET status='failed',error_code=?,finished_at=? WHERE id=? AND status='reserved'").bind(error,now.toISOString(),id).run();
  return {status:'failed'};
}
