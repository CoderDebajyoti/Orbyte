import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {clockKeys, getAutomationMode, setAutomationMode, reserveAutomation, completeAutomation, failAutomation, normalizeSource, DAILY_NEURONS, digestCutoff} from '../src/lib/admin/automation.ts';
import {getPublicActivity} from '../src/lib/public-activity.ts';
import {hasArticleCover} from '../src/data/articles.ts';
import {handleAutomation} from '../src/lib/admin/automation-http.ts';
import {storedCoverResponse, decodeStoredCover, storeAutomatedCover} from '../src/lib/social-cover-storage.ts';
function database(){
  const sqlite=new DatabaseSync(':memory:');
  for(const m of ['0001_initial_schema.sql','0002_article_kind.sql','0003_automation.sql','0005_social_covers.sql','0007_ist_schedule_quota.sql']) sqlite.exec(readFileSync(new URL('../migrations/'+m,import.meta.url),'utf8'));
  function statement(sql,args=[]){
    return {bind(...a){return statement(sql,a.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v));},
      async first(){return sqlite.prepare(sql).get(...args)??null;},
      async all(){return {success:true,results:sqlite.prepare(sql).all(...args)};},
      async run(){return {success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};
  }
  return {sqlite,db:{prepare:statement,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}}};
}
const now=new Date('2026-12-29T08:00:00Z'); // Tuesday IST
const evidence='The example research team announced a software release for its developer tooling. The published announcement states that the release includes a new documentation page and a command-line setup guide. The announcement does not report performance figures or usage metrics.';
function source(overrides={}) {
  return {kind:'news',title:'Research team announces developer tooling',publisher:'Untrusted label',url:'https://github.blog/news-insights/example-release/?utm_source=feed',publishedAt:'2026-12-29T07:00:00Z',categorySlug:'software-engineering',evidence,...overrides};
}
function commit(overrides={}) {
  return source({kind:'github-update',title:'Orbyte: Add editor automation controls',url:'https://github.com/CoderDebajyoti/Orbyte/commit/'+'a'.repeat(40),...overrides});
}
const valid={
  verified:true,title:'Developer tooling release introduces setup documentation',
  summary:'An example research team announced a developer tooling release that includes a new documentation page and command-line setup guide.',
  paragraphs:[
    {section:'introduction',text:'The example research team has announced a release of software intended for developers, according to its published announcement.',evidence:'The example research team announced a software release for its developer tooling.'},
    {section:'development',text:'The group says the release includes a documentation page and a guide for setting up the tooling from the command line.',evidence:'the release includes a new documentation page and a command-line setup guide.'}
  ]
};
function count(sqlite){return Number(sqlite.prepare('SELECT COUNT(*) n FROM articles').get().n);}
test('automation starts paused and secret is mandatory and actually checked',async()=>{
  const {db,sqlite}=database();
  try{
    assert.equal(await getAutomationMode(db),'off');
    assert.equal((await reserveAutomation(db,[source()],now)).status,'disabled');
    assert.equal(count(sqlite),0);
    const secret='s'.repeat(43), wrong='w'.repeat(43);
    const req=(token,body={action:'reserve',candidates:[source()]})=>new Request('https://example.org/api/automation/run',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await handleAutomation(req(secret),db,undefined,now)).status,503);
    assert.equal((await handleAutomation(req(wrong),db,secret,now)).status,401);
    const resp=await handleAutomation(req(secret),db,secret,now);
    assert.equal(resp.status,200);assert.equal((await resp.json()).status,'disabled');
    assert.equal(resp.headers.get('Cache-Control'),'private, no-store');
    assert.equal((await handleAutomation(new Request('https://example.org/api/automation/run'),db,secret,now)).status,405);
    assert.equal((await handleAutomation(req(secret,{action:'reserve',candidates:'bad'}),db,secret,now)).status,200); // paused, no work
  }finally{sqlite.close();}
});
test('day lock and free budget reservation survive retries; GitHub update wins the two weekly slots',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'draft');
    const first=await reserveAutomation(db,[source(),commit()],now);
    assert.equal(first.status,'reserved');assert.equal(first.budget,DAILY_NEURONS);assert.equal(first.maxCalls,2);assert.equal(first.candidate.kind,'github-update');
    assert.equal((await reserveAutomation(db,[source()],now)).status,'already_attempted');
    await failAutomation(db,first.id,'quota',now);
    assert.equal((await reserveAutomation(db,[source()],now)).status,'already_attempted');
    const wed=new Date('2026-12-30T08:00:00Z');
    const next=await reserveAutomation(db,[commit(),source()],wed);
    assert.equal(next.status,'reserved');assert.equal(next.candidate.kind,'news');
    assert.equal(next.candidate.publisher,'GitHub Blog');
    assert.ok(!next.candidate.url.includes('utm_source'));
    assert.equal(Number(sqlite.prepare('SELECT MAX(reserved_neurons) max FROM automation_runs').get().max),DAILY_NEURONS);
  }finally{sqlite.close();}
});
test('source evidence validation, atomic publishing, duplicate source prevention and no repeat completion',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'publish');
    const run=await reserveAutomation(db,[source()],now);
    await assert.rejects(completeAutomation(db,run.id,{...valid,verified:false},now),/verification_failed/);
    assert.equal(count(sqlite),0);
    const wrong={...valid,paragraphs:valid.paragraphs.map(p=>({...p,evidence:'Unsupported made up quote for testing'}))};
    await assert.rejects(completeAutomation(db,run.id,wrong,now),/verification_failed/);
    assert.equal(count(sqlite),0);
    const saved=await completeAutomation(db,run.id,valid,now);
    assert.equal(saved.status,'published');assert.equal(count(sqlite),1);
    const row=sqlite.prepare('SELECT status,ai_assisted,article_kind,featured FROM articles').get();
    assert.equal(row.status,'published');assert.equal(row.ai_assisted,1);assert.equal(row.article_kind,'news');assert.equal(row.featured,1);
    assert.equal(sqlite.prepare('SELECT url FROM article_sources').get().url,run.candidate.url);
    assert.equal(sqlite.prepare('SELECT status FROM automation_runs').get().status,'published');
    await assert.rejects(completeAutomation(db,run.id,valid,now),/run_unavailable/);
    const wed=new Date('2026-12-30T08:00:00Z');
    assert.equal((await reserveAutomation(db,[source({url:'https://github.blog/news-insights/example-release/?utm_campaign=x'})],wed)).status,'no_fresh_source');
  }finally{sqlite.close();}
});
test('draft-only, pause and downgrade are respected; no automatic publication on a mode change',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'publish');
    const run=await reserveAutomation(db,[source()],now);
    await setAutomationMode(db,'off');
    await assert.rejects(completeAutomation(db,run.id,valid,now),/automation_disabled/);assert.equal(count(sqlite),0);
    await setAutomationMode(db,'draft');
    const saved=await completeAutomation(db,run.id,valid,now);
    assert.equal(saved.status,'draft');
    assert.equal(sqlite.prepare('SELECT status,published_at FROM articles').get().published_at,null);assert.equal(sqlite.prepare('SELECT featured FROM articles').get().featured,1);
  }finally{sqlite.close();}
});
test('reject untrusted/stale candidates and publish dates are scoped to both IST and UTC',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'draft');
    const candidates=[source({url:'https://evil.example/news'}),source({url:'https://github.blog.evil.example/'}),source({publishedAt:'2026-12-10T00:00:00Z'}),commit({url:'https://github.com/Other/Repo/commit/'+'a'.repeat(40)})];
    assert.equal((await reserveAutomation(db,candidates,now)).status,'no_fresh_source');
    assert.equal(count(sqlite),0);
    assert.throws(()=>normalizeSource('http://github.blog/news','news'),/invalid_source/);
    const midnight=new Date('2026-12-29T19:00:00Z');
    assert.equal(clockKeys(midnight).day,'2026-12-30');assert.equal(clockKeys(midnight).utc,'2026-12-29');
    const first=await reserveAutomation(db,[source()],now);
    assert.equal(first.status,'reserved');
    assert.equal((await reserveAutomation(db,[source({url:'https://github.blog/news-insights/another-release/',title:'A separate overnight engineering announcement'})],midnight)).status,'reserved');
    assert.equal((await reserveAutomation(db,[source()],midnight)).status,'already_attempted');
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM automation_runs WHERE day_utc=?').get('2026-12-29').n,2);
  }finally{sqlite.close();}
});


test('My Activity only shows published, verified personal GitHub updates', async()=>{
  const {db,sqlite}=database();
  try {
    await setAutomationMode(db,'draft');
    const run=await reserveAutomation(db,[commit()],now);
    assert.equal(run.status,'reserved');
    const draft=await completeAutomation(db,run.id,valid,now);
    assert.deepEqual(await getPublicActivity(db),[]);
    sqlite.prepare("UPDATE articles SET status='published',published_at=? WHERE id=?").run(now.toISOString(),draft.articleId);
    const updates=await getPublicActivity(db);
    assert.equal(updates.length,1);
    assert.equal(updates[0].repository,'Orbyte');
    assert.equal(updates[0].date,'2026-12-29T07:00:00.000Z');
    assert.equal(updates[0].title,valid.title);
    sqlite.prepare("UPDATE articles SET status='archived' WHERE id=?").run(draft.articleId);
    assert.deepEqual(await getPublicActivity(db),[]);
  } finally {sqlite.close();}
});

test('automation allows attributed first-party photo only, otherwise no cover',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'draft');
    const run=await reserveAutomation(db,[source({
      url:'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=123',
      photo:{url:'https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg',alt:'Officials at the technology launch'}
    })],now);
    const draft=await completeAutomation(db,run.id,valid,now);
    const record=sqlite.prepare('SELECT cover_image,image_source_type,image_attribution FROM articles WHERE id=?').get(draft.articleId);
    assert.equal(record.cover_image,'https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg');
    assert.equal(record.image_source_type,'official');
    assert.match(record.image_attribution,/Press Information Bureau/);
    assert.equal(hasArticleCover({coverImage:record.cover_image,imageSourceType:record.image_source_type}),true);
    assert.equal(hasArticleCover({coverImage:'none'}),false);
    assert.equal(hasArticleCover({coverImage:'/images/articles/ai-edge.svg',imageSourceType:'editorial-illustration'}),false);
  } finally {sqlite.close();}
});

test('AI and CS editorial focus beats generic telecom; commit days remain preferred',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'draft');
    const telecom=source({title:'Department of Telecommunications reviews broadband growth',url:'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=123',categorySlug:'cloud-devops'});
    const ai=source({title:'AI model research tooling released',url:'https://huggingface.co/blog/example',categorySlug:'ai-machine-learning'});
    const wed=new Date('2026-12-30T08:00:00Z');
    const chosen=await reserveAutomation(db,[telecom,source(),ai],wed);
    assert.equal(chosen.status,'reserved');assert.equal(chosen.candidate.categorySlug,'ai-machine-learning');
  }finally{sqlite.close();}
});

test('verified automated PIB covers persist separately and serve directly; other runs and bad bytes cannot store',async()=>{
  const {db,sqlite}=database();
  try{
    await setAutomationMode(db,'draft');
    const photo={url:'https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg',alt:'Officials at the technology launch'};
    const pib=source({url:'https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=123',photo});
    const run=await reserveAutomation(db,[pib],now);
    assert.equal(run.status,'reserved');
    const saved=await completeAutomation(db,run.id,valid,now);
    const secret='s'.repeat(43);
    const req=(id,image)=>new Request('https://orbyte.example.org/api/automation/run',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json','X-Orbyte-Cover':'1'},body:JSON.stringify({action:'store_cover',id,image})});
    const bytes=Buffer.from([255,216,255,0]);
    assert.equal((await (await handleAutomation(req(run.id,bytes.toString('base64')),db,secret,now)).json()).status,'cover_stored');
    assert.equal((await (await handleAutomation(req(run.id,'ZmFrZQ=='),db,secret,now)).json()).status,'invalid_image');
    assert.equal((await (await handleAutomation(req('a'.repeat(36),bytes.toString('base64')),db,secret,now)).json()).status,'no_article');
    assert.equal(await storedCoverResponse(db,saved.articleId,'https://static.pib.gov.in/WriteReadData/userfiles/image/other.jpg'),null);
    const response=await storedCoverResponse(db,saved.articleId,photo.url);
    assert.ok(response);assert.equal(response.headers.get('Content-Type'),'image/jpeg');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
    assert.equal(decodeStoredCover('a'.repeat(600004)),null);
  }finally{sqlite.close();}
});

test('period digest stores every commit, groups project updates, rejects overlapping boundaries',async()=>{
  const {db,sqlite}=database();
  const friday=new Date('2027-01-01T01:54:00Z');
  const refs=[
    {title:'Orbyte: Add analytics dashboard',url:'https://github.com/CoderDebajyoti/Orbyte/commit/'+'b'.repeat(40),publishedAt:'2026-12-29T02:00:00.000Z'},
    {title:'React-Portfolio: Fix project images',url:'https://github.com/CoderDebajyoti/React-Portfolio/commit/'+'c'.repeat(40),publishedAt:'2026-12-31T19:00:00.000Z'},
  ];
  const digest=commit({title:'Build digest: 2026-12-29 to 2027-01-01',url:refs[1].url,publishedAt:refs[1].publishedAt,periodStart:'2026-12-29T02:30:00+05:30',periodEnd:'2027-01-01T02:30:00+05:30',commits:refs,evidence:evidence+' Orbyte: Add analytics dashboard. React-Portfolio: Fix project images.'});
  try{
    await setAutomationMode(db,'draft');
    const wrong={...digest,commits:[{...refs[0],publishedAt:'2026-12-28T20:59:59.000Z'},refs[1]]};
    assert.equal((await reserveAutomation(db,[wrong],friday)).status,'no_fresh_source');
    const endBoundary={...digest,commits:[refs[0],{...refs[1],publishedAt:'2026-12-31T21:00:00.000Z'}],publishedAt:'2026-12-31T21:00:00.000Z'};
    assert.equal((await reserveAutomation(db,[endBoundary],friday)).status,'no_fresh_source');
    const run=await reserveAutomation(db,[source(),digest],friday);
    assert.equal(run.status,'reserved');assert.equal(run.candidate.commits.length,2);
    const saved=await completeAutomation(db,run.id,valid,friday);
    assert.equal(saved.title,digest.title);
    const links=sqlite.prepare('SELECT url,published_at,verified FROM article_sources ORDER BY sort_order').all();
    assert.deepEqual(links.map(r=>r.url),refs.map(r=>r.url));
    assert.deepEqual(links.map(r=>r.published_at),refs.map(r=>r.publishedAt));
    assert.ok(links.every(r=>r.verified===1));
    const body=sqlite.prepare('SELECT sections_json FROM articles').get().sections_json;
    assert.match(body,/Add analytics dashboard/);assert.match(body,/Fix project images/);
    sqlite.prepare("UPDATE articles SET status='published',published_at=? WHERE id=?").run(friday.toISOString(),saved.articleId);
    assert.equal((await getPublicActivity(db))[0].repository,'Multiple projects');
  }finally{sqlite.close();}
});


test('midnight digest transition preserves the previously reported Jan 1 cutoff',()=>{
  const jan1=new Date('2027-01-01T00:00:00Z');
  const jan5=new Date('2027-01-05T00:00:00Z');
  const jan8=new Date('2027-01-08T00:00:00Z');
  assert.equal(new Date(digestCutoff(jan1)).toISOString(),'2026-12-31T21:00:00.000Z');
  assert.equal(new Date(digestCutoff(jan5)).toISOString(),'2027-01-04T18:30:00.000Z');
  assert.equal(new Date(digestCutoff(jan8)).toISOString(),'2027-01-07T18:30:00.000Z');
});

test('migration 0007 retains historical reservations, status and article links while allowing same UTC day across IST midnight',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('PRAGMA foreign_keys=ON');
  for(const m of ['0001_initial_schema.sql','0002_article_kind.sql','0003_automation.sql','0006_manual_generation.sql'])db.exec(readFileSync(new URL('../migrations/'+m,import.meta.url),'utf8'));
  db.exec("INSERT INTO articles(id,slug,title,excerpt,category_slug,category_name,cover_image,cover_alt) VALUES ('article','article','Article','Summary','software-engineering','Software','none','No image')");
  db.exec("INSERT INTO automation_runs(id,day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,article_id,started_at) VALUES ('old','2027-01-01','2027-01-01','2026-W53','news','draft','draft','https://github.blog/old','old','{}',1000,'article','2027-01-01T01:00:00Z')");
  const before=db.prepare("SELECT * FROM automation_runs WHERE id='old'").get();
  db.exec(readFileSync(new URL('../migrations/0007_ist_schedule_quota.sql',import.meta.url),'utf8'));
  assert.deepEqual(db.prepare("SELECT * FROM automation_runs WHERE id='old'").get(),before);
  db.exec("INSERT INTO automation_runs(id,day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,started_at) VALUES ('new','2027-01-02','2027-01-01','2026-W53','news','draft','reserved','https://github.blog/new','new','{}',900,'2027-01-01T19:00:00Z')");
  assert.throws(()=>db.exec("INSERT INTO automation_runs SELECT 'repeat',day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,article_id,error_code,started_at,finished_at FROM automation_runs WHERE id='new'"),/UNIQUE/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM automation_runs').get().n,2);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();}
});

test('automatic news persists a licensed source photograph before caching; arbitrary hosts or attribution rejected',async()=>{
  const photo={url:'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Server_racks.jpg/960px-Server_racks.jpg',alt:'Reference photograph: server racks',creator:'Example photographer',license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',source:'https://commons.wikimedia.org/wiki/File:Server_racks.jpg'};
  const {db,sqlite}=database();
  try {
    await setAutomationMode(db,'draft');
    const run=await reserveAutomation(db,[source()],now);
    const draft=await completeAutomation(db,run.id,{...valid,coverPhoto:photo},now);
    assert.equal(draft.generatedCover,undefined);
    const record=sqlite.prepare('SELECT cover_image,image_source_type,image_attribution FROM articles WHERE id=?').get(draft.articleId);
    assert.equal(record.cover_image,photo.url);
    assert.equal(record.image_source_type,'licensed');
    assert.match(record.image_attribution,/CC BY 4.0/);
    assert.match(record.image_attribution,/commons.wikimedia.org/);
    const jpeg=Buffer.from([255,216,255,16,255,217]).toString('base64');
    assert.equal((await storeAutomatedCover(db,run.id,jpeg,now,undefined,photo.url.replace('Server_racks','Different'))).status,'no_approved_cover');
    assert.equal((await storeAutomatedCover(db,run.id,jpeg,now,undefined,photo.url)).status,'cover_stored');
    const response=await storedCoverResponse(db,draft.articleId,photo.url);
    assert.equal(response.headers.get('content-type'),'image/jpeg');
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[...Buffer.from(jpeg,'base64')]);
  }finally{sqlite.close();}
  for(const invalid of [{...photo,url:photo.url.replace('thumb.wikimedia.org','example.org')},{...photo,license:'CC BY-NC 4.0'},{...photo,source:'https://commons.wikimedia.org/wiki/File:Wrong.jpg'}]){
    const {db,sqlite}=database();
    try{
      await setAutomationMode(db,'draft');
      const run=await reserveAutomation(db,[source()],now);
      const draft=await completeAutomation(db,run.id,{...valid,coverPhoto:invalid},now);
      assert.equal(sqlite.prepare('SELECT cover_image FROM articles WHERE id=?').get(draft.articleId).cover_image,'none');
      assert.equal(draft.generatedCover,undefined);
    }finally{sqlite.close();}
  }
});

test('new first-party source hosts normalize without relaxing origin/path guard',async()=>{
  const {normalizeSource}=await import('../src/lib/admin/automation.ts');
  for(const url of ['https://www.ncsc.gov.uk/news/example','https://blog.talosintelligence.com/update/','https://www.nist.gov/news-events/news/2026/12/example','https://aws.amazon.com/blogs/aws/example/','https://kubernetes.io/blog/2026/12/31/example/','https://news.mit.edu/2026/example','https://blogs.nvidia.com/blog/example','https://www.esa.int/articles/example','https://www.ycombinator.com/blog/example'])assert.equal(normalizeSource(url,'news'),url);
  assert.throws(()=>normalizeSource('https://blog.talosintelligence.com.evil.example/a','news'));
  assert.throws(()=>normalizeSource('https://aws.amazon.com/account','news'));
  assert.throws(()=>normalizeSource('https://kubernetes.io/docs/example','news'));
});
