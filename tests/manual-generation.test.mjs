import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {queueManualGeneration,claimManualGeneration,reserveManualGeneration,completeManualGeneration,failManualGeneration,dispatchManualGeneration,manualWindow,getManualRun,MANUAL_COOLDOWN_MINUTES,manualCooldownUntil,getManualAvailability,formatManualCountdown} from '../src/lib/admin/manual-generation.ts';
import {reserveAutomation,setAutomationMode,similarRecentTopic,MAX_DAILY_ATTEMPTS,MAX_DAILY_RESERVED_NEURONS,MAX_UTC_RESERVED_NEURONS,DAILY_NEURONS} from '../src/lib/admin/automation.ts';

function database(){
  const sqlite=new DatabaseSync(':memory:');
  for(const name of ['0001_initial_schema.sql','0002_article_kind.sql','0003_automation.sql','0005_social_covers.sql','0006_manual_generation.sql','0007_ist_schedule_quota.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  function statement(sql,args=[]){return {bind(...a){return statement(sql,a)},async first(){return sqlite.prepare(sql).get(...args)??null},async all(){return {success:true,results:sqlite.prepare(sql).all(...args)}},async run(){return {success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}}
  const db={prepare:statement,async batch(ss){sqlite.exec('BEGIN');try{const results=[];for(const s of ss)results.push(await s.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}};
  return {db,sqlite};
}
const now=new Date('2027-01-01T02:00:00Z');
const after=(n)=>new Date(now.getTime()+n*MANUAL_COOLDOWN_MINUTES*60000);
function digest(){
  const w=manualWindow(now),refs=[
    {title:'Orbyte: Add admin article tools',url:'https://github.com/CoderDebajyoti/Orbyte/commit/'+'a'.repeat(40),publishedAt:new Date(w.start+1000).toISOString()},
    {title:'React-Portfolio: Update navigation layout',url:'https://github.com/CoderDebajyoti/React-Portfolio/commit/'+'b'.repeat(40),publishedAt:new Date(w.end-1000).toISOString()}
  ];
  return {kind:'github-update',title:'Build digest: 2026-12-29 to 2027-01-01',url:refs[1].url,publishedAt:refs[1].publishedAt,categorySlug:'software-engineering',periodStart:new Date(w.start).toISOString(),periodEnd:new Date(w.end).toISOString(),commits:refs,evidence:'Public repository Orbyte. Commit message: Add admin article tools. Public repository React-Portfolio. Commit message: Update navigation layout. Reporting period from Tuesday to Friday. Two public commits across two repositories.'};
}
test('manual digest is real Orbyte generation, zero AI budget, draft-only even in auto-publish mode',async()=>{
 const {db,sqlite}=database();
 try{
  await setAutomationMode(db,'publish');
  const job=await queueManualGeneration(db,'github-update','',now);
  assert.equal((await getManualRun(db,job.id)).reserved_neurons,0);
  await assert.rejects(queueManualGeneration(db,'news','',now),/manual_cooldown/);
  await claimManualGeneration(db,job.id,now);
  await assert.rejects(claimManualGeneration(db,job.id,now),/manual_unavailable/);
  const res=await reserveManualGeneration(db,job.id,[digest()],now);
  assert.equal(res.status,'reserved'); assert.equal(res.candidate.commits.length,2); assert.equal(res.mode,'draft');
  const result=await completeManualGeneration(db,job.id,{format:'commit-metadata'},now);
  assert.equal(result.status,'draft');
  const a=sqlite.prepare('SELECT status,ai_assisted,cover_image,sections_json,featured FROM articles WHERE id=?').get(result.articleId);
  assert.equal(a.status,'draft');assert.equal(a.ai_assisted,0);assert.equal(a.featured,1);assert.equal(a.cover_image,'none');
  assert.match(a.sections_json,/React-Portfolio/);assert.match(a.sections_json,/Add admin article tools/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM article_sources WHERE article_id=? AND verified=1').get(result.articleId).n,2);
  await assert.rejects(completeManualGeneration(db,job.id,{format:'commit-metadata'},now),/manual_unavailable/);
  const duplicate=await queueManualGeneration(db,'github-update','',after(1));
  await claimManualGeneration(db,duplicate.id,after(1));
  assert.equal((await reserveManualGeneration(db,duplicate.id,[digest()],after(1))).status,'no_fresh_source');
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM articles').get().n,1);
 }finally{sqlite.close()}
});
test('combined daily cap counts failed manual attempts and scheduled attempt',async()=>{
 const {db,sqlite}=database();
 try{
  await setAutomationMode(db,'draft');
  assert.equal((await reserveAutomation(db,[digest()],now)).status,'reserved');
  for(let i=0;i<MAX_DAILY_ATTEMPTS-1;i++){const when=after(i);const j=await queueManualGeneration(db,'news','',when);await failManualGeneration(db,j.id,'verification_failed',when)}
  await assert.rejects(queueManualGeneration(db,'news','',after(MAX_DAILY_ATTEMPTS-1)),/manual_limit_or_busy/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM manual_generation_runs').get().n,MAX_DAILY_ATTEMPTS-1);
  assert.equal(sqlite.prepare('SELECT (SELECT SUM(reserved_neurons) FROM automation_runs)+(SELECT SUM(reserved_neurons) FROM manual_generation_runs) n').get().n,MAX_DAILY_RESERVED_NEURONS);
  assert.equal((await reserveAutomation(db,[digest()],now)).status,'already_attempted');
 }finally{sqlite.close()}
});
test('manual workflow dispatch has fixed repository and id, no automatic retry',async()=>{
 const {db,sqlite}=database();
 try{
  const j=await queueManualGeneration(db,'news','ai-machine-learning',now);
  let calls=0;
  const r=await dispatchManualGeneration(db,j,'github_pat_test',async(url,init)=>{
    calls++;assert.equal(url,'https://api.github.com/repos/CoderDebajyoti/Orbyte/actions/workflows/orbyte-daily.yml/dispatches');assert.equal(init.redirect,'manual');assert.equal(JSON.parse(init.body).inputs.manual_request_id,j.id);return new Response(null,{status:204});
  });
  assert.equal(r.status,'queued');assert.equal(calls,1);
  await failManualGeneration(db,j.id,'source_unavailable',now);
  const j2=await queueManualGeneration(db,'news','',after(1));
  await assert.rejects(dispatchManualGeneration(db,j2,'github_pat_test',async()=>{throw Error('network')}),/dispatch_failed/);
  assert.equal((await getManualRun(db,j2.id)).status,'failed');
 }finally{sqlite.close()}
});


test('five manual attempts block a scheduled reservation, while IST midnight resets the project budget',async()=>{
 const {db,sqlite}=database();
 try{
  await setAutomationMode(db,'draft');
  for(let i=0;i<MAX_DAILY_ATTEMPTS;i++){const when=after(i);const j=await queueManualGeneration(db,'news','',when);await failManualGeneration(db,j.id,'verification_failed',when)}
  assert.equal((await reserveAutomation(db,[digest()],now)).status,'daily_limit');
  // New IST day in the same UTC date gets a fresh project budget.
  const newISTDay=new Date('2027-01-01T19:00:00Z');
  for(let i=0;i<MAX_DAILY_ATTEMPTS;i++){
    const when=new Date(newISTDay.getTime()+i*MANUAL_COOLDOWN_MINUTES*60000);
    const j=await queueManualGeneration(db,'news','',when);await failManualGeneration(db,j.id,'verification_failed',when);
  }
  assert.equal(sqlite.prepare('SELECT SUM(reserved_neurons) n FROM manual_generation_runs WHERE day_utc=?').get('2027-01-01').n,MAX_UTC_RESERVED_NEURONS);
  await assert.rejects(queueManualGeneration(db,'news','',new Date(newISTDay.getTime()+MAX_DAILY_ATTEMPTS*MANUAL_COOLDOWN_MINUTES*60000)),/manual_limit_or_busy/);
  // Cloudflare UTC reset alone cannot reopen the same IST day.
  await assert.rejects(queueManualGeneration(db,'news','',new Date('2027-01-02T00:05:00Z')),/manual_limit_or_busy/);
  assert.ok((await queueManualGeneration(db,'news','',new Date('2027-01-02T18:31:00Z'))).id);
 }finally{sqlite.close()}
});


test('manual cooldown survives failure and prevents rapid clicks including across midnight',async()=>{
 const {db,sqlite}=database();
 try{
  const first=new Date('2027-01-01T23:50:00Z');
  const job=await queueManualGeneration(db,'news','',first);
  await failManualGeneration(db,job.id,'verification_failed',first);
  for(const minutes of [0,2,9]){
    const later=new Date(first.getTime()+minutes*60000);
    await assert.rejects(queueManualGeneration(db,'news','',later),/manual_cooldown/);
  }
  const later=new Date(first.getTime()+MANUAL_COOLDOWN_MINUTES*60000);
  const accepted=await queueManualGeneration(db,'news','',later);
  assert.ok(accepted.id);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM manual_generation_runs').get().n,2);
  await assert.rejects(queueManualGeneration(db,'github-update','',new Date(later.getTime()+MANUAL_COOLDOWN_MINUTES*60000)),/manual_limit_or_busy/);
 }finally{sqlite.close()}
});


test('legacy 1000-neuron reservations count their real amount against new 4500 ceiling',async()=>{
 const {db,sqlite}=database();
 try{
  sqlite.prepare("INSERT INTO manual_generation_runs(id,day_ist,day_utc,kind,status,reserved_neurons,requested_at) VALUES ('old','2027-01-01','2027-01-01','news','failed',1000,'2027-01-01T00:00:00Z')").run();
  for(let i=0;i<3;i++){const when=after(i);const j=await queueManualGeneration(db,'news','',when);await failManualGeneration(db,j.id,'verification_failed',when)}
  await assert.rejects(queueManualGeneration(db,'news','',after(3)),/manual_limit_or_busy/);
  assert.equal(sqlite.prepare("SELECT SUM(reserved_neurons) n FROM manual_generation_runs WHERE day_ist='2027-01-01'").get().n,1000+3*DAILY_NEURONS);
 }finally{sqlite.close()}
});

test('manual build digest saves a licensed reference photo at creation without AI',async()=>{
  const {db,sqlite}=database();
  const photo={url:'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/90/A_Programmer%27s_Workstation.JPG/960px-A_Programmer%27s_Workstation.JPG',alt:"Reference photograph: a programmer's workstation",creator:'Bsmalley',license:'CC BY-SA 3.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/3.0/',source:'https://commons.wikimedia.org/wiki/File:A_Programmer%27s_Workstation.JPG'};
  try{
    const job=await queueManualGeneration(db,'github-update','',now);
    await claimManualGeneration(db,job.id,now);
    await reserveManualGeneration(db,job.id,[digest()],now);
    const result=await completeManualGeneration(db,job.id,{format:'commit-metadata',coverPhoto:photo},now);
    const row=sqlite.prepare('SELECT cover_image,image_source_type,image_attribution,ai_assisted FROM articles WHERE id=?').get(result.articleId);
    assert.equal(row.cover_image,photo.url);
    assert.equal(row.image_source_type,'licensed');
    assert.match(row.image_attribution,/Bsmalley/);assert.equal(row.ai_assisted,0);
    assert.equal(result.generatedCover,undefined);
  }finally{sqlite.close();}
});

test('dispatch rejects redirects without forwarding PAT and records sanitized GitHub status',async()=>{
 const {db,sqlite}=database();
 try{
  const time=new Date('2027-01-02T12:00:00Z');
  let j=await queueManualGeneration(db,'news',null,time), calls=0;
  await assert.rejects(dispatchManualGeneration(db,j,'github_pat_test',async(url,init)=>{calls++;assert.equal(init.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.com/untrusted'}});}),/dispatch_redirect/);
  assert.equal(calls,1);assert.equal((await getManualRun(db,j.id)).error_code,'dispatch_redirect');
  j=await queueManualGeneration(db,'news',null,new Date(time.getTime()+31*60000));
  await assert.rejects(dispatchManualGeneration(db,j,'github_pat_test',async()=>{calls++;return new Response('private remote body',{status:403});}),/dispatch_http_403/);
  assert.equal(calls,2);assert.equal((await getManualRun(db,j.id)).error_code,'dispatch_http_403');
 }finally{sqlite.close()}
});

test('countdown derives the exact ten-minute deadline from latest request time',()=>{
 assert.equal(MANUAL_COOLDOWN_MINUTES,10);
 assert.equal(new Date(manualCooldownUntil('2027-01-02T15:16:23.837Z')).toISOString(),'2027-01-02T15:26:23.837Z');
 assert.equal(manualCooldownUntil(undefined),0);
 assert.equal(manualCooldownUntil('invalid'),0);
});

function news(title,url,when){
 return {kind:'news',title,publisher:'GitHub Blog',url:'https://github.blog/'+url,publishedAt:when.toISOString(),categorySlug:'software-engineering',evidence:'A developer team announced a new software release. The announcement describes a setup guide and a documentation page. The release is available in the public repository for review.'};
}
test('manual and scheduled retry choose another source after verification failure, without relaxing quotas',async()=>{
 const {db,sqlite}=database();
 try{
  await setAutomationMode(db,'draft');
  const when=new Date('2027-01-02T14:00:00Z'),later=new Date(when.getTime()+11*60_000);
  const rejected=news('Compiler incremental caching improvements','compiler-cache',when);
  const other=news('Database migration documentation improvements','db-migrations',when);
  const j=await queueManualGeneration(db,'news',null,when);
  await claimManualGeneration(db,j.id,when);
  assert.equal((await reserveManualGeneration(db,j.id,[rejected],when)).candidate.url,rejected.url);
  await failManualGeneration(db,j.id,'verification_failed',when);
  const j2=await queueManualGeneration(db,'news',null,later);
  await claimManualGeneration(db,j2.id,later);
  assert.equal((await reserveManualGeneration(db,j2.id,[rejected,other],later)).candidate.url,other.url);
  await failManualGeneration(db,j2.id,'verification_failed',later);
  const next=new Date('2027-01-02T19:00:00Z');
  const third=news('Python type checker diagnostics','python-diagnostics',next);
  const result=await reserveAutomation(db,[rejected,other,third],next);
  assert.equal(result.status,'reserved');assert.equal(result.candidate.url,third.url);
 }finally{sqlite.close()}
});
test('recent topic suppression compares original source and headline but does not block unrelated news',async()=>{
 const {db,sqlite}=database();
 try{
  const when=new Date('2027-01-02T14:00:00Z');
  const a=news('Kubernetes container networking policy improvements','network-original',when);
  const repeated=news('New container networking policy improvements for Kubernetes','network-reworded',when);
  const other=news('Kubernetes storage snapshot scheduling improvements','storage',when);
  assert.equal(similarRecentTopic(a.title,repeated.title),true);
  assert.equal(similarRecentTopic(a.title,other.title),false);
  const j=await queueManualGeneration(db,'news',null,when);
  await claimManualGeneration(db,j.id,when);
  await reserveManualGeneration(db,j.id,[a],when);
  const result=await completeManualGeneration(db,j.id,{verified:true,title:'New developer software release includes documentation',summary:'A developer team announced a new software release with a public setup guide and documentation page.',paragraphs:[
    {section:'introduction',text:'A developer team says it has made a new release of its software available for review.',evidence:'A developer team announced a new software release.'},
    {section:'development',text:'The announcement points readers to documentation and a guide explaining how to get started.',evidence:'The announcement describes a setup guide and a documentation page.'}
  ]},when);
  sqlite.prepare('UPDATE articles SET created_at=? WHERE id=?').run(when.toISOString(),result.articleId);
  const later=new Date(when.getTime()+11*60_000),j2=await queueManualGeneration(db,'news',null,later);
  await claimManualGeneration(db,j2.id,later);
  assert.equal((await reserveManualGeneration(db,j2.id,[repeated,other],later)).candidate.url,other.url);
  await failManualGeneration(db,j2.id,'source_unavailable',later);
  const next=new Date('2027-01-02T19:00:00Z');
  await setAutomationMode(db,'draft');
  const third=news('Python static analysis diagnostics','typecheck',next);
  assert.equal((await reserveAutomation(db,[repeated,third],next)).candidate.url,third.url);
 }finally{sqlite.close()}
});

test('exhausted combined quota shows midnight IST rather than expired ten-minute cooldown',async()=>{
 const {db,sqlite}=database();
 try{
  const time=new Date('2027-01-02T15:00:00Z');
  for(let i=0;i<MAX_DAILY_ATTEMPTS;i++){
    const when=new Date(time.getTime()+i*11*60_000);
    const j=await queueManualGeneration(db,'news','',when);
    await failManualGeneration(db,j.id,'verification_failed',when);
  }
  const now=new Date('2027-01-02T16:00:00Z');
  const limits=await getManualAvailability(db,now);
  assert.equal(limits.used,5);assert.equal(limits.remaining,0);
  assert.equal(new Date(limits.newsQuotaUntil).toISOString(),'2027-01-02T18:30:00.000Z');
  assert.equal(limits.digestQuotaUntil,limits.newsQuotaUntil);
  assert.equal(formatManualCountdown((limits.newsQuotaUntil-now.getTime())/1000),'02:30:00');
  const reset=await getManualAvailability(db,new Date('2027-01-02T18:30:00Z'));
  assert.equal(reset.used,0);assert.equal(reset.newsQuotaUntil,0);
 }finally{sqlite.close()}
});
test('counts scheduled runs and uses later UTC reset when both days exhaust account ceiling',async()=>{
 const {db,sqlite}=database();
 try{
  const when=new Date('2027-01-02T00:00:00Z');
  for(let i=0;i<5;i++){const t=new Date(when.getTime()+i*11*60_000),j=await queueManualGeneration(db,'news',null,t);await failManualGeneration(db,j.id,'verification_failed',t);}
  const later=new Date('2027-01-02T19:00:00Z');
  for(let i=0;i<5;i++){const t=new Date(later.getTime()+i*11*60_000),j=await queueManualGeneration(db,'news',null,t);await failManualGeneration(db,j.id,'verification_failed',t);}
  const limits=await getManualAvailability(db,new Date('2027-01-02T20:00:00Z'));
  assert.equal(limits.used,5);
  assert.equal(new Date(limits.newsQuotaUntil).toISOString(),'2027-01-03T18:30:00.000Z');
  assert.equal(limits.digestQuotaUntil,limits.newsQuotaUntil);
 }finally{sqlite.close()}
});
