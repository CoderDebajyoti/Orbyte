import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {emptyForm,saveAdminArticle,getAdminArticle,archiveAdminArticle} from '../src/lib/admin/articles.ts';
import {regenerateArticleCover,findReplacement,CoverSearchBusy} from '../src/lib/admin/regenerate-cover.ts';
function fixture(){
  const sql=new DatabaseSync(':memory:');
  for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  sql.exec('PRAGMA foreign_keys=ON');
  function statement(s,args=[]){
    const values=args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
    return {bind(...a){return statement(s,a);},async first(){return sql.prepare(s).get(...values)??null;},async all(){return {success:true,results:sql.prepare(s).all(...values)};},async run(){return {success:true,meta:{changes:Number(sql.prepare(s).run(...values).changes)}};}};
  }
  const db={prepare:statement,async batch(stmts){sql.exec('BEGIN');try{const results=[];for(const s of stmts)results.push(await s.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
  return {db,sql};
}
const url=n=>'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Data_center_'+n+'.jpg/960px-Data_center_'+n+'.jpg';
const source=n=>'https://commons.wikimedia.org/wiki/File:Data_center_'+n+'.jpg';
const photo=n=>({url:url(n),alt:'Reference photograph: data center '+n,attribution:'Test creator \u00b7 CC BY 4.0 \u00b7 '+source(n)+' \u00b7 https://creativecommons.org/licenses/by/4.0/',bytes:Uint8Array.from([255,216,255,n,217]).buffer});
const form={...emptyForm(),title:'Data center news',excerpt:'An engineering update.',categorySlug:'cloud-devops',sections:{introduction:'Actual text.'},sources:[{title:'Source',publisher:'Example',url:'https://example.com/one'}]};
test('seven replacements retain exactly one image, article content and references; failures keep current photo',async()=>{
 const {db,sql}=fixture();try{
 const id=await saveAdminArticle(db,form,'draft');
 const before=await getAdminArticle(db,id);
 for(let i=1;i<=7;i++){const result=await regenerateArticleCover(db,id,[],async()=>photo(i));assert.equal(result.coverImage,url(i));assert.equal(sql.prepare('SELECT COUNT(*) n FROM article_social_covers WHERE article_id=?').get(id).n,1);}
 const cached=sql.prepare('SELECT source_url,image_bytes FROM article_social_covers WHERE article_id=?').get(id);
 assert.equal(cached.source_url,url(7));assert.deepEqual([...cached.image_bytes],[255,216,255,7,217]);
 assert.equal(await regenerateArticleCover(db,id,[],async()=>null),null);
 await assert.rejects(regenerateArticleCover(db,id,[],async()=>photo(7)),/No suitable alternative/);
 const after=await getAdminArticle(db,id);
 for(const name of ['title','excerpt','sections_json','status','slug','published_at','article_kind'])assert.equal(after.row[name],before.row[name]);
 assert.deepEqual(after.sources,before.sources);
 sql.exec("CREATE TRIGGER reject_cover BEFORE UPDATE OF cover_image ON articles BEGIN SELECT RAISE(ABORT,'test rollback'); END");
 await assert.rejects(regenerateArticleCover(db,id,[],async()=>photo(8)),/test rollback/);
 assert.equal(sql.prepare('SELECT source_url FROM article_social_covers WHERE article_id=?').get(id).source_url,url(7));
 assert.equal((await getAdminArticle(db,id)).row.cover_image,url(7));
 await archiveAdminArticle(db,id);await assert.rejects(regenerateArticleCover(db,id,[],async()=>photo(9)),/active, real articles/);
 }finally{sql.close();}
});
test('search ignores current and previously rejected photos, unlicensed records and chooses another real JPEG',async()=>{
 const {db,sql}=fixture();try{
 const id=await saveAdminArticle(db,{...form,coverImage:url(1)},'draft');
 const row=(await getAdminArticle(db,id)).row;
 const meta=v=>({value:v});
 const page=(n,license='CC BY 4.0')=>({title:'File:Data_center_'+n+'.jpg',imageinfo:[{mime:'image/jpeg',width:1200,height:800,thumburl:url(n)+'?utm_source=commons.wikimedia.org',descriptionurl:source(n),extmetadata:{ImageDescription:meta('Data center photograph'),Artist:meta('Test creator'),LicenseShortName:meta(license),LicenseUrl:meta('https://creativecommons.org/licenses/by/4.0/')}}]});
 const requests=[];
 const found=await findReplacement(row,[url(2)],async(input)=>{requests.push(String(input));if(String(input).startsWith('https://commons.wikimedia.org/w/api.php'))return Response.json({query:{pages:[page(1),page(2),page(3,'All rights reserved'),page(4)]}});return new Response(Uint8Array.from([255,216,255,4,217]),{headers:{'content-type':'image/jpeg'}});});
 assert.equal(found.url,url(4));assert.equal(requests.length,2);assert.equal(requests[1],url(4));
 }finally{sql.close();}
});
test('concurrent edit aborts replacement, leaving old cached cover alone',async()=>{
 const {db,sql}=fixture();try{
 const id=await saveAdminArticle(db,form,'draft');await regenerateArticleCover(db,id,[],async()=>photo(1));
 await assert.rejects(regenerateArticleCover(db,id,[],async()=>{sql.prepare("UPDATE articles SET updated_at='2027-01-01T00:00:00.000Z' WHERE id=?").run(id);return photo(2);}),/Article changed/);
 assert.equal(sql.prepare('SELECT source_url FROM article_social_covers WHERE article_id=?').get(id).source_url,url(1));
 }finally{sql.close();}
});

test('Wikimedia throttling stops further requests and preserves a retry delay',async()=>{
 let requests=0;
 await assert.rejects(findReplacement({title:'',excerpt:'',category_slug:'cloud-devops',cover_image:'none'},[],async()=>{requests++;return new Response(null,{status:429,headers:{'Retry-After':'30'}});}),e=>e instanceof CoverSearchBusy&&e.retryAfter===30);
 assert.equal(requests,1);
});
test('owner browser selected photos cannot misstate their source filename',async()=>{
 const {db,sql}=fixture();try{
 const id=await saveAdminArticle(db,form,'draft');
 await assert.rejects(regenerateArticleCover(db,id,[],async()=>({...photo(1),attribution:photo(2).attribution})),/No suitable alternative/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM article_social_covers').get().n,0);
 }finally{sql.close();}
});

test('AI novelty or food photo is rejected in favor of meaningful computing context',async()=>{
 const row={title:'',excerpt:'',category_slug:'ai-machine-learning',cover_image:'none'};
 let downloads=0;
 const found=await findReplacement(row,[],async(input)=>{
  const u=new URL(String(input));if(u.hostname!=='commons.wikimedia.org'){downloads++;return new Response(new Uint8Array([255,216,255,1]),{headers:{'content-type':'image/jpeg'}});}
  const meta=value=>({value});
  if(u.searchParams.get('gsrsearch')?.startsWith('artificial intelligence'))return Response.json({query:{pages:[{title:'File:Data_center_1.jpg',imageinfo:[{mime:'image/jpeg',width:1000,height:680,thumburl:url(1),descriptionurl:source(1),extmetadata:{Artist:meta('Test creator'),ImageDescription:meta('Artificial intelligence cookies photograph'),LicenseShortName:meta('CC BY 4.0'),LicenseUrl:meta('https://creativecommons.org/licenses/by/4.0/')}}]}]}});
  if(u.searchParams.get('gsrsearch')?.startsWith('graphics card'))return Response.json({query:{pages:[{title:'File:Data_center_2.jpg',imageinfo:[{mime:'image/jpeg',width:1000,height:680,thumburl:url(2),descriptionurl:source(2),extmetadata:{Artist:meta('Test creator'),ImageDescription:meta('Graphics card photograph'),LicenseShortName:meta('CC BY 4.0'),LicenseUrl:meta('https://creativecommons.org/licenses/by/4.0/')}}]}]}});
  return Response.json({query:{pages:[]}});
 });
 assert.equal(downloads,1);assert.equal(found.url,url(2));
});
