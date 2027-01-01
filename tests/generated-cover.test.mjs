import test from 'node:test';
import assert from 'node:assert/strict';
import { generatedCoverPath, isGeneratedCoverPath, renderGeneratedCover, generatedPngPath } from '../src/lib/generated-cover.ts';
import { hasArticleCover } from '../src/data/articles.ts';
import { socialMetadata } from '../src/lib/social-metadata.ts';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generatedCoverSpec, storeAutomatedCover, storedCoverResponse, generatedCoverAvailable } from '../src/lib/social-cover-storage.ts';
test('generated cover route is tightly scoped',()=>{
 assert.equal(generatedCoverPath('ai-update','2027-01-01'),'/editorial-cover/ai-update?v=2027-01-01');
 assert.equal(generatedCoverPath('../private'),'none');
 assert.equal(isGeneratedCoverPath('/editorial-cover/hello'),true);
 assert.equal(isGeneratedCoverPath('https://evil.test/editorial-cover/hello'),false);
 assert.equal(hasArticleCover({coverImage:'/editorial-cover/hello',imageSourceType:'editorial-illustration'}),true);
 assert.equal(hasArticleCover({coverImage:'/images/articles/old.svg',imageSourceType:'editorial-illustration'}),false);
});
test('original cover is deterministic, bounded and escaped',()=>{
 const svg=renderGeneratedCover('<script>alert(1)</script>& title','software-engineering','2027-01-01');
 assert.match(svg,/ORBYTE/);assert.match(svg,/EDITORIAL GRAPHIC/);assert.match(svg,/2027-01-01/);
 assert.doesNotMatch(svg,/<script>|<image|<foreignObject|href=/);
 assert.match(svg,/&lt;script&gt;/);
 assert.equal(svg,renderGeneratedCover('<script>alert(1)</script>& title','software-engineering','2027-01-01'));
 assert.ok(renderGeneratedCover('x'.repeat(10000),'x'.repeat(10000),'bad').length<8500);
});
test('category motifs provide distinct bounded visual art',()=>{
 const ai=renderGeneratedCover('Headline','ai-machine-learning','2027-01-01');
 const software=renderGeneratedCover('Headline','software-engineering','2027-01-01');
 const cyber=renderGeneratedCover('Headline','cybersecurity','2027-01-01');
 assert.match(ai,/translate\(806 194\)/);assert.match(ai,/M68 117L156 91/);
 assert.match(software,/M94 105L201 77/);assert.match(cyber,/M165 94L232 118/);
});
test('social metadata retains a platform-compatible raster fallback for generated SVG',()=>{
 const m=socialMetadata(new URL('https://example.com/articles/hello'),undefined,'/editorial-cover/hello','Editorial visual');
 assert.equal(m.image,'https://example.com/images/orbyte-social.png');assert.equal(m.dimensions.type,'image/png');
});
test('same generated PNG stored, served, and visible in social metadata; title edits invalidate',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 try{
 for(const name of ['0001_initial_schema.sql','0002_article_kind.sql','0003_automation.sql','0005_social_covers.sql','0006_manual_generation.sql','0007_ist_schedule_quota.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 sqlite.exec("INSERT INTO articles(id,slug,title,excerpt,category_slug,category_name,cover_image,cover_alt,created_at) VALUES('a','article','Build update','Summary','software-engineering','Software Engineering','generated','Editorial graphic','2027-01-01T01:00:00Z'); INSERT INTO manual_generation_runs(id,day_ist,day_utc,kind,status,reserved_neurons,requested_at,candidate_json,article_id) VALUES('run','2027-01-01','2027-01-01','github-update','draft',0,'2027-01-01T01:00:00Z','{}','a')");
 function statement(sql,args=[]){return {bind(...a){return statement(sql,a.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x))},async first(){return sqlite.prepare(sql).get(...args)??null},async run(){return {success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}}
 const db={prepare:statement};
 const spec=await generatedCoverSpec(db,'a');
 assert.equal(spec.date,'2027-01-01');assert.match(spec.key,/^generated:v2:/);
 const render=spawnSync(process.execPath,['--experimental-strip-types','scripts/render-editorial-cover.mjs'],{input:JSON.stringify(spec),encoding:'utf8',timeout:20000,maxBuffer:600000});
 assert.equal(render.status,0,render.stderr);
 const bytes=Buffer.from(render.stdout,'base64');
 assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);
 assert.equal(bytes.readUInt32BE(16),1200);assert.equal(bytes.readUInt32BE(20),675);
 assert.equal(await generatedCoverAvailable(db,'a',spec.key),false);
 assert.equal((await storeAutomatedCover(db,'run',render.stdout,new Date(),'bad-key')).status,'no_approved_cover');
 assert.equal((await storeAutomatedCover(db,'run',render.stdout,new Date(),spec.key)).status,'cover_stored');
 assert.equal(await generatedCoverAvailable(db,'a',spec.key),true);
 const served=await storedCoverResponse(db,'a',spec.key);
 assert.equal(served.headers.get('Content-Type'),'image/png');assert.deepEqual(Buffer.from(await served.arrayBuffer()),bytes);
 const m=socialMetadata(new URL('https://example.com/articles/article'),undefined,generatedPngPath('/editorial-cover/article?v=2027-01-01'),'Editorial graphic');
 assert.equal(m.image,'https://example.com/editorial-cover/article?v=2027-01-01&format=png');
 assert.deepEqual(m.dimensions,{width:1200,height:675,type:'image/png'});assert.equal(m.fallback,false);
 sqlite.exec("UPDATE articles SET status='published',published_at='2027-01-02T00:00:00Z' WHERE id='a'");
 assert.equal((await generatedCoverSpec(db,'a')).key,spec.key);
 sqlite.exec("UPDATE articles SET title='Revised title' WHERE id='a'");
 const revised=await generatedCoverSpec(db,'a');
 assert.notEqual(revised.key,spec.key);assert.equal(await generatedCoverAvailable(db,'a',revised.key),false);assert.equal(await storedCoverResponse(db,'a',revised.key),null);
 }finally{sqlite.close()}
});
