import { TECHNOLOGY_CATEGORIES } from '../../data/site.ts';
import { AutomationError, candidate, clockKeys, DAILY_NEURONS, MAX_DAILY_ATTEMPTS, MAX_DAILY_RESERVED_NEURONS, MAX_UTC_ATTEMPTS, MAX_UTC_RESERVED_NEURONS, quotaWhere, quotaArgs, digestCutoff, MAX_AI_CALLS, MODEL, editorialPriority, recentNewsTopics, similarRecentTopic, similar, titleKey, validatedArticle, type Candidate } from './automation.ts';
import { prepareAdminArticleSave } from './articles.ts';
export {MAX_DAILY_ATTEMPTS};
export const MANUAL_BUDGET=DAILY_NEURONS;
export const MANUAL_COOLDOWN_MINUTES=10;
export function manualCooldownUntil(requestedAt:string|undefined):number{
  const time=requestedAt?Date.parse(requestedAt):NaN;
  return Number.isFinite(time)?time+MANUAL_COOLDOWN_MINUTES*60_000:0;
}
// Compute the real limits from both histories, not the 20-row UI list.
export async function getManualAvailability(db:D1Database,now=new Date()){
  const keys=clockKeys(now);
  const row=await db.prepare("SELECT COALESCE(SUM(CASE WHEN day_ist=? THEN 1 ELSE 0 END),0) ist_count,COALESCE(SUM(CASE WHEN day_utc=? THEN 1 ELSE 0 END),0) utc_count,COALESCE(SUM(CASE WHEN day_ist=? THEN reserved_neurons ELSE 0 END),0) ist_neurons,COALESCE(SUM(CASE WHEN day_utc=? THEN reserved_neurons ELSE 0 END),0) utc_neurons FROM (SELECT day_ist,day_utc,reserved_neurons FROM automation_runs WHERE day_ist=? OR day_utc=? UNION ALL SELECT day_ist,day_utc,reserved_neurons FROM manual_generation_runs WHERE day_ist=? OR day_utc=?)").bind(keys.day,keys.utc,keys.day,keys.utc,keys.day,keys.utc,keys.day,keys.utc).first<{ist_count:number;utc_count:number;ist_neurons:number;utc_neurons:number}>();
  if(!row)throw Error('Quota status unavailable');
  const istReset=Date.parse(keys.day+'T00:00:00+05:30')+86_400_000;
  const utcReset=Date.parse(keys.utc+'T00:00:00Z')+86_400_000;
  const quotaUntil=(reservation:number)=>Math.max(
    row.ist_count>=MAX_DAILY_ATTEMPTS||row.ist_neurons+reservation>MAX_DAILY_RESERVED_NEURONS?istReset:0,
    row.utc_count>=MAX_UTC_ATTEMPTS||row.utc_neurons+reservation>MAX_UTC_RESERVED_NEURONS?utcReset:0);
  return {used:row.ist_count,remaining:Math.max(0,MAX_DAILY_ATTEMPTS-row.ist_count),newsQuotaUntil:quotaUntil(MANUAL_BUDGET),digestQuotaUntil:quotaUntil(0)};
}
export function formatManualCountdown(seconds:number){
  const whole=Math.max(0,Math.ceil(seconds)),hours=Math.floor(whole/3600),mins=Math.floor(whole/60)%60,secs=whole%60;
  return (hours?String(hours).padStart(2,'0')+':':'')+String(mins).padStart(2,'0')+':'+String(secs).padStart(2,'0');
}
type Kind='news'|'github-update';
type Job={id:string;day_ist:string;day_utc:string;kind:Kind;category_slug:string|null;status:string;reserved_neurons:number;requested_at:string;started_at:string|null;finished_at:string|null;source_url:string|null;title_key:string|null;candidate_json:string|null;article_id:string|null;error_code:string|null};
const fail=(code:string,status=400):never=>{throw new AutomationError(code,status);};
export function manualWindow(now:Date){
  const local=new Date(now.getTime()+330*60000),weekday=local.getUTCDay();
  const cutoff=digestCutoff(local);
  const end=(weekday===2||weekday===5)&&now.getTime()>=cutoff?cutoff:Math.floor(now.getTime()/1000)*1000;
  const days=end===cutoff&&weekday===5?3:4;
  const previous=new Date(local);previous.setUTCDate(previous.getUTCDate()-days);
  return {start:end===cutoff?digestCutoff(previous):end-days*86400000,end};
}
export async function getManualRun(db:D1Database,id:string){return db.prepare('SELECT * FROM manual_generation_runs WHERE id=?').bind(id).first<Job>();}
export async function getManualHistory(db:D1Database){
  return (await db.prepare('SELECT id,kind,category_slug,status,requested_at,finished_at,reserved_neurons,error_code,article_id FROM manual_generation_runs ORDER BY requested_at DESC LIMIT 20').all<Pick<Job,'id'|'kind'|'category_slug'|'status'|'requested_at'|'finished_at'|'reserved_neurons'|'error_code'|'article_id'>>()).results??[];
}
export async function queueManualGeneration(db:D1Database,kind:unknown,category:unknown,now=new Date()){
  if(kind!=='news'&&kind!=='github-update')return fail('invalid_kind');
  const categorySlug=kind==='news'&&typeof category==='string'&&category!==''?category:null;
  if(categorySlug&&!TECHNOLOGY_CATEGORIES.some(c=>c.slug===categorySlug))return fail('invalid_category');
  const keys=clockKeys(now),id=crypto.randomUUID();
  const cooldownSince=new Date(now.getTime()-MANUAL_COOLDOWN_MINUTES*60000).toISOString();
  // One pending request at a time. Count every attempt including failures, in both calendar days.
  const result=await db.prepare(
    "INSERT INTO manual_generation_runs(id,day_ist,day_utc,kind,category_slug,status,reserved_neurons,requested_at) "+
    "SELECT ?,?,?,?,?,'queued',?,? WHERE "+
    quotaWhere()+" "+
    "AND NOT EXISTS(SELECT 1 FROM manual_generation_runs WHERE requested_at>?) "+
    "AND NOT EXISTS(SELECT 1 FROM manual_generation_runs WHERE status IN ('queued','collecting','reserved') AND requested_at>?)"
  ).bind(id,keys.day,keys.utc,kind,categorySlug,kind==='news'?MANUAL_BUDGET:0,now.toISOString(),...quotaArgs(keys,true,kind==='news'?MANUAL_BUDGET:0),cooldownSince,new Date(now.getTime()-45*60000).toISOString()).run();
  if(Number(result.meta?.changes)!==1){
    if(await db.prepare('SELECT id FROM manual_generation_runs WHERE requested_at>? LIMIT 1').bind(cooldownSince).first())return fail('manual_cooldown',409);
    return fail('manual_limit_or_busy',409);
  }
  return {id,kind,categorySlug};
}
export async function dispatchManualGeneration(db:D1Database,job:{id:string},token:string,fetcher:typeof fetch=fetch){
  if(!token||!/^github_pat_[A-Za-z0-9_]+$/.test(token))return fail('dispatch_not_configured',503);
  // Explicitly reject redirect responses. Older Workers compatibility dates
  // throw before sending a request with redirect:'error'. Never follow redirects
  // carrying the repository-scoped PAT.
  let failure='dispatch_failed';
  try{
    const response=await fetcher('https://api.github.com/repos/CoderDebajyoti/Orbyte/actions/workflows/orbyte-daily.yml/dispatches',{
      method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'Orbyte-manual-generation','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:'main',inputs:{manual_request_id:job.id}}),signal:AbortSignal.timeout(12000)
    });
    if(!response.ok){
      // Store only a fixed, non-secret diagnostic status; never include the API body.
      failure=response.status>=300&&response.status<400?'dispatch_redirect':[401,403,404,422,429].includes(response.status)?'dispatch_http_'+response.status:'dispatch_http_error';
      throw new Error(failure);
    }
    return {status:'queued'};
  }catch{
    // Dispatch may have been accepted before an ambiguous network failure; prevent all automatic retries.
    await db.prepare("UPDATE manual_generation_runs SET status='failed',error_code=?,finished_at=? WHERE id=? AND status='queued'").bind(failure,new Date().toISOString(),job.id).run();
    return fail(failure,503);
  }
}
export async function claimManualGeneration(db:D1Database,id:string,now=new Date()){
  const keys=clockKeys(now);
  const result=await db.prepare("UPDATE manual_generation_runs SET status='collecting',started_at=? WHERE id=? AND status='queued' AND day_ist=? AND day_utc=? AND requested_at>?").bind(now.toISOString(),id,keys.day,keys.utc,new Date(now.getTime()-45*60000).toISOString()).run();
  if(Number(result.meta?.changes)!==1)return fail('manual_unavailable',409);
  const row=await getManualRun(db,id);if(!row)return fail('manual_unavailable',409);
  const window=manualWindow(new Date(row.requested_at));
  return {status:'collecting',kind:row.kind,category:row.category_slug,requestedAt:row.requested_at,periodStart:new Date(window.start).toISOString(),periodEnd:new Date(window.end).toISOString()};
}
export async function reserveManualGeneration(db:D1Database,id:string,raw:unknown,now=new Date()){
  const run=await getManualRun(db,id),keys=clockKeys(now);
  if(!run||run.status!=='collecting'||run.day_ist!==keys.day||run.day_utc!==keys.utc)return fail('manual_unavailable',409);
  if(!Array.isArray(raw)||raw.length>16)return fail('invalid_candidates');
  const candidates:Candidate[]=[];
  for(const v of raw){try{const c=candidate(v,now,run.kind==='github-update'?manualWindow(new Date(run.requested_at)):undefined);if(c.kind===run.kind&&(!run.category_slug||c.categorySlug===run.category_slug)&&(c.kind!=='github-update'||c.commits?.length))candidates.push(c);}catch(e){if(!(e instanceof AutomationError))throw e;}}
  candidates.sort((a,b)=>editorialPriority(a)-editorialPriority(b)||b.publishedAt.localeCompare(a.publishedAt));
  const old=(await db.prepare("SELECT title FROM articles WHERE is_demonstration=0 AND (status='published' OR slug NOT LIKE 'local-review-%') ORDER BY COALESCE(published_at,created_at) DESC LIMIT 100").all<{title:string}>()).results??[];
  const recent=await recentNewsTopics(db,now);
  for(const c of candidates){
    if(c.kind==='news'&&recent.some(t=>similarRecentTopic(t,c.title)))continue;
    if(old.some(r=>similar(titleKey(r.title),titleKey(c.title))))continue;
    const urls=(c.commits??[{url:c.url}]).map(r=>r.url);
    const already=await db.prepare("SELECT COUNT(DISTINCT s.url) n FROM article_sources s JOIN articles a ON a.id=s.article_id WHERE s.url IN (SELECT value FROM json_each(?)) AND (s.verified=1 OR a.status='published')").bind(JSON.stringify(urls)).first<{n:number}>();
    if(Number(already?.n)>=urls.length)continue;
    const retryAfter=new Date(now.getTime()-24*60*60*1000).toISOString(),key=titleKey(c.title);
    const result=await db.prepare("UPDATE manual_generation_runs SET status='reserved',candidate_json=?,source_url=?,title_key=? WHERE id=? AND status='collecting' "+
      "AND NOT EXISTS(SELECT 1 FROM manual_generation_runs WHERE id<>? AND title_key=? AND status IN ('reserved','draft')) "+
      "AND (?!='news' OR NOT EXISTS(SELECT 1 FROM manual_generation_runs WHERE id<>? AND (source_url=? OR title_key=?) AND status='failed' AND error_code='verification_failed' AND requested_at>=?)) "+
      "AND (?!='news' OR NOT EXISTS(SELECT 1 FROM automation_runs WHERE (source_url=? OR title_key=?) AND (status IN ('reserved','draft','published') OR (status='failed' AND error_code='verification_failed' AND started_at>=?))))")
      .bind(JSON.stringify(c),c.url,key,id,id,key,c.kind,id,c.url,key,retryAfter,c.kind,c.url,key,retryAfter).run();
    if(Number(result.meta?.changes)===1)return {status:'reserved',id,mode:'draft',candidate:c,budget:DAILY_NEURONS,model:MODEL,maxCalls:MAX_AI_CALLS};
  }
  await failManualGeneration(db,id,'no_fresh_source',now);
  return {status:'no_fresh_source'};
}
export async function completeManualGeneration(db:D1Database,id:string,raw:unknown,now=new Date()){
  const run=await getManualRun(db,id),keys=clockKeys(now);
  if(!run||run.status!=='reserved'||!run.candidate_json||run.day_ist!==keys.day||run.day_utc!==keys.utc)return fail('manual_unavailable',409);
  const c=JSON.parse(run.candidate_json) as Candidate;
  const form=validatedArticle(raw,c,run.day_ist);
  form.slug='manual-'+run.day_ist+'-'+id.slice(0,8);
  const old=(await db.prepare("SELECT title FROM articles WHERE is_demonstration=0 AND slug NOT LIKE 'local-review-%' ORDER BY COALESCE(published_at,created_at) DESC LIMIT 100").all<{title:string}>()).results??[];
  if(old.some(r=>similar(titleKey(r.title),titleKey(form.title))))return fail('duplicate_article',409);
  const save=await prepareAdminArticleSave(db,form,'draft');
  const refs=c.commits??[{url:c.url,publishedAt:c.publishedAt}];
  const dates=db.prepare("UPDATE article_sources SET published_at=(SELECT json_extract(value,'$.publishedAt') FROM json_each(?) WHERE json_extract(value,'$.url')=article_sources.url),verified=1 WHERE article_id=? AND url IN (SELECT json_extract(value,'$.url') FROM json_each(?))").bind(JSON.stringify(refs),save.articleId,JSON.stringify(refs));
  // CHECK(status) deliberately aborts the entire D1 batch when a competing completion has consumed the request.
  const guard=db.prepare("UPDATE manual_generation_runs SET status=CASE WHEN status='reserved' THEN 'draft' ELSE 'invalid' END,article_id=?,finished_at=?,error_code=NULL WHERE id=?").bind(save.articleId,now.toISOString(),id);
  const results=await db.batch([...save.statements,dates,guard]);
  if(results.some(r=>!r.success)||Number(results.at(-1)?.meta?.changes)!==1)return fail('publication_failed',409);
  return {status:'draft',articleId:save.articleId,slug:form.slug,title:form.title};
}
export async function failManualGeneration(db:D1Database,id:string,reason:unknown,now=new Date()){
  const codes=new Set(['quota','source_unavailable','generation_failed','verification_failed','publication_failed','configuration','timeout','no_fresh_source','duplicate_article']);
  const error=typeof reason==='string'&&codes.has(reason)?reason:'generation_failed';
  await db.prepare("UPDATE manual_generation_runs SET status='failed',error_code=?,finished_at=? WHERE id=? AND status IN ('queued','collecting','reserved')").bind(error,now.toISOString(),id).run();
  return {status:'failed'};
}
