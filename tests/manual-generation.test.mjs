import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {queueManualGeneration,claimManualGeneration,reserveManualGeneration,completeManualGeneration,failManualGeneration,dispatchManualGeneration,manualWindow,getManualRun} from '../src/lib/admin/manual-generation.ts';
import {reserveAutomation,setAutomationMode} from '../src/lib/admin/automation.ts';

function database(){
  const sqlite=new DatabaseSync(':memory:');
  for(const name of ['0001_initial_schema.sql','0002_article_kind.sql','0003_automation.sql','0005_social_covers.sql','0006_manual_generation.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  function statement(sql,args=[]){return {bind(...a){return statement(sql,a)},async first(){return sqlite.prepare(sql).get(...args)??null},async all(){return {success:true,results:sqlite.prepare(sql).all(...args)}},async run(){return {success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}}
  const db={prepare:statement,async batch(ss){sqlite.exec('BEGIN');try{const results=[];for(const s of ss)results.push(await s.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}};
  return {db,sqlite};
}
const now=new Date('2027-01-01T02:00:00Z');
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
  await assert.rejects(queueManualGeneration(db,'news','',now),/manual_limit_or_busy/);
  await claimManualGeneration(db,job.id,now);
  await assert.rejects(claimManualGeneration(db,job.id,now),/manual_unavailable/);
  const res=await reserveManualGeneration(db,job.id,[digest()],now);
  assert.equal(res.status,'reserved'); assert.equal(res.candidate.commits.length,2); assert.equal(res.mode,'draft');
  const result=await completeManualGeneration(db,job.id,{format:'commit-metadata'},now);
  assert.equal(result.status,'draft');
  const a=sqlite.prepare('SELECT status,ai_assisted,cover_image,sections_json FROM articles WHERE id=?').get(result.articleId);
  assert.equal(a.status,'draft');assert.equal(a.ai_assisted,0);assert.equal(a.cover_image,'generated');
  assert.match(a.sections_json,/React-Portfolio/);assert.match(a.sections_json,/Add admin article tools/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM article_sources WHERE article_id=? AND verified=1').get(result.articleId).n,2);
  await assert.rejects(completeManualGeneration(db,job.id,{format:'commit-metadata'},now),/manual_unavailable/);
  const duplicate=await queueManualGeneration(db,'github-update','',now);
  await claimManualGeneration(db,duplicate.id,now);
  assert.equal((await reserveManualGeneration(db,duplicate.id,[digest()],now)).status,'no_fresh_source');
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM articles').get().n,1);
 }finally{sqlite.close()}
});
test('combined daily cap counts failed manual attempts and scheduled attempt',async()=>{
 const {db,sqlite}=database();
 try{
  await setAutomationMode(db,'draft');
  assert.equal((await reserveAutomation(db,[digest()],now)).status,'reserved');
  for(let i=0;i<2;i++){const j=await queueManualGeneration(db,'news','',now);await failManualGeneration(db,j.id,'verification_failed',now)}
  await assert.rejects(queueManualGeneration(db,'news','',now),/manual_limit_or_busy/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM manual_generation_runs').get().n,2);
  assert.equal((await reserveAutomation(db,[digest()],now)).status,'already_attempted');
 }finally{sqlite.close()}
});
test('manual workflow dispatch has fixed repository and id, no automatic retry',async()=>{
 const {db,sqlite}=database();
 try{
  const j=await queueManualGeneration(db,'news','ai-machine-learning',now);
  let calls=0;
  const r=await dispatchManualGeneration(db,j,'github_pat_test',async(url,init)=>{
    calls++;assert.equal(url,'https://api.github.com/repos/CoderDebajyoti/Orbyte/actions/workflows/orbyte-daily.yml/dispatches');assert.equal(init.redirect,'error');assert.equal(JSON.parse(init.body).inputs.manual_request_id,j.id);return new Response(null,{status:204});
  });
  assert.equal(r.status,'queued');assert.equal(calls,1);
  await failManualGeneration(db,j.id,'source_unavailable',now);
  const j2=await queueManualGeneration(db,'news','',now);
  await assert.rejects(dispatchManualGeneration(db,j2,'github_pat_test',async()=>{throw Error('network')}),/dispatch_failed/);
  assert.equal((await getManualRun(db,j2.id)).status,'failed');
 }finally{sqlite.close()}
});
