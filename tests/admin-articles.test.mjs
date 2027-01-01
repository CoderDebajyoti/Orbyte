import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { emptyForm, saveAdminArticle, archiveAdminArticle, deleteArchivedArticle, getAdminArticle, listAdminArticles, readArticleForm, readEditorRequest, ArticleValidationError } from '../src/lib/admin/articles.ts';

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_initial_schema.sql', import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0002_article_kind.sql', import.meta.url),'utf8'));
  for(const migration of ['0003_automation.sql','0004_analytics.sql','0005_social_covers.sql','0006_manual_generation.sql','0007_ist_schedule_quota.sql']){
    sqlite.exec(readFileSync(new URL('../migrations/'+migration,import.meta.url),'utf8'));
  }
  sqlite.exec('PRAGMA foreign_keys=ON');
  function statement(sql,args=[]){
    const s={bind(...a){return statement(sql,a);},async first(){return sqlite.prepare(sql).get(...args)??null;},async all(){return {success:true,results:sqlite.prepare(sql).all(...args)};},async run(){return {success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};
    return s;
  }
  const db={prepare:statement,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
  return {sqlite,db};
}
function sample(overrides={}) {
  return {...emptyForm(),title:'A sample engineering dispatch',excerpt:'A short summary for an isolated test.',sections:{introduction:'Paragraph one.\n\nParagraph two.'},sources:[{title:'Reference',publisher:'Example',url:'https://example.com/official'}],...overrides};
}
function publicCount(sqlite){return Number(sqlite.prepare("SELECT COUNT(*) AS n FROM articles WHERE status='published'").get().n);}

test('draft, publish, edit, archive and restore use the existing schema and hide nonpublished posts',async()=>{
  const {db,sqlite}=database();
  try{
    const id=await saveAdminArticle(db,sample(),'draft');
    const draft=await getAdminArticle(db,id);
    assert.equal(draft.row.article_kind,'news');assert.equal(draft.row.status,'draft');assert.equal(draft.row.published_at,null);assert.equal(publicCount(sqlite),0);
    assert.equal(draft.sources.length,1);assert.equal(draft.sources[0].verified,0);
    assert.deepEqual(JSON.parse(draft.row.sections_json).introduction,['Paragraph one.','Paragraph two.']);
    const sameId=await saveAdminArticle(db,sample({title:'Updated title',slug:'different-slug'}),'publish',id);
    assert.equal(sameId,id);
    const live=await getAdminArticle(db,id);
    assert.equal(live.row.slug,draft.row.slug);assert.equal(live.row.title,'Updated title');assert.equal(live.row.status,'published');assert.ok(live.row.published_at);assert.equal(publicCount(sqlite),1);
    const firstPublished=live.row.published_at;
    assert.equal((await listAdminArticles(db,'published')).total,1);
    await saveAdminArticle(db,sample({sources:[{title:'New source',publisher:'Example',url:'https://example.com/new'}]}),'publish',id);
    const updated=await getAdminArticle(db,id);
    assert.equal(updated.sources.length,1);assert.equal(updated.sources[0].title,'New source');assert.equal(updated.row.published_at,firstPublished);
    await archiveAdminArticle(db,id);assert.equal(publicCount(sqlite),0);
    assert.equal((await getAdminArticle(db,id)).row.status,'archived');assert.equal((await listAdminArticles(db,'archived')).total,1);
    await saveAdminArticle(db,sample(),'draft',id);
    assert.equal((await getAdminArticle(db,id)).row.status,'draft');assert.equal(publicCount(sqlite),0);
  }finally{sqlite.close();}
});

test('publication date sorting is chronological in both directions and never-published drafts remain last',async()=>{
  const {db,sqlite}=database();
  try{
    const first=await saveAdminArticle(db,sample({title:'First'}),'publish');
    const second=await saveAdminArticle(db,sample({title:'Second'}),'publish');
    const draft=await saveAdminArticle(db,sample({title:'Draft'}),'draft');
    sqlite.prepare('UPDATE articles SET published_at=?, updated_at=? WHERE id=?').run('2026-12-20T04:00:00+05:30','2026-12-31T00:00:00Z',first);
    sqlite.prepare('UPDATE articles SET published_at=?, updated_at=? WHERE id=?').run('2026-12-20T00:00:00Z','2026-12-20T00:00:00Z',second);
    assert.deepEqual((await listAdminArticles(db,'all',1,'newest')).rows.map(r=>r.id),[second,first,draft]);
    assert.deepEqual((await listAdminArticles(db,'all',1,'oldest')).rows.map(r=>r.id),[first,second,draft]);
    assert.deepEqual((await listAdminArticles(db,'published',1,'oldest')).rows.map(r=>r.id),[first,second]);
  }finally{sqlite.close();}
});

test('GitHub update type persists through publication and edit',async()=>{
  const {db,sqlite}=database();
  try{
    const id=await saveAdminArticle(db,sample({kind:'github-update'}),'draft');
    assert.equal((await getAdminArticle(db,id)).row.article_kind,'github-update');
    await saveAdminArticle(db,sample({kind:'github-update'}),'publish',id);
    assert.equal((await listAdminArticles(db,'published')).rows[0].article_kind,'github-update');
    await assert.rejects(saveAdminArticle(db,sample({kind:'invalid'}),'draft',id),/article type/);
  }finally{sqlite.close();}
});

test('validation refuses duplicate slugs, unsafe URLs, duplicate sources, invalid category, excessive summaries and missing publication sections/sources',async()=>{
  const {db,sqlite}=database();
  try{
    await saveAdminArticle(db,sample(),'draft');
    const rejects=[
      [sample(), 'draft', /slug already exists/],
      [sample({slug:'different',sources:[{title:'x',publisher:'x',url:'javascript:alert(1)'}]}),'draft',/valid HTTP/],
      [sample({slug:'different',coverImage:'//evil.example/pic.svg'}),'draft',/HTTPS image/],
      [sample({slug:'different',excerpt:Array(51).fill('word').join(' ')}),'draft',/50 words/],
      [sample({slug:'different',categorySlug:'fake'}),'draft',/category/],
      [sample({slug:'different',sources:[]}),'publish',/at least one source/],
      [sample({slug:'different',sections:{}}),'publish',/at least one article section/],
      [sample({slug:'different',sources:[{title:'a',publisher:'p',url:'https://example.com'},{title:'b',publisher:'p',url:'https://example.com/'}]}),'publish',/duplicate source/],
    ];
    for(const [form,intent,pattern] of rejects) await assert.rejects(saveAdminArticle(db,form,intent),pattern);
    assert.equal((await listAdminArticles(db)).total,1);assert.equal(publicCount(sqlite),0);
  }finally{sqlite.close();}
});

test('source replacement is atomic on a failed batch; no article is partially published',async()=>{
  const {db,sqlite}=database();
  try{
    const id=await saveAdminArticle(db,sample(),'draft');
    const before=await getAdminArticle(db,id);
    sqlite.exec("CREATE TRIGGER fail_source BEFORE INSERT ON article_sources WHEN NEW.title='Simulated failure' BEGIN SELECT RAISE(ABORT,'test failure'); END;");
    await assert.rejects(saveAdminArticle(db,sample({title:'Must roll back',sources:[{title:'Simulated failure',publisher:'x',url:'https://example.com/new'}]}),'publish',id));
    const after=await getAdminArticle(db,id);
    assert.equal(after.row.title,before.row.title);assert.equal(after.row.status,'draft');assert.deepEqual(after.sources,before.sources);
  }finally{sqlite.close();}
});

test('editor parses bounded URL encoded forms and rejects invalid or oversize bodies',async()=>{
  const request=new Request('http://localhost:4321/admin/articles/new',{method:'POST',body:new URLSearchParams({title:'Plain text <b>not HTML</b>',excerpt:'Hello'})});
  const data=await readEditorRequest(request);
  assert.equal(readArticleForm(data).title,'Plain text <b>not HTML</b>');
  await assert.rejects(readEditorRequest(new Request('http://localhost:4321/admin/articles/new',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}})),e=>e instanceof ArticleValidationError&&e.status===415);
  await assert.rejects(readEditorRequest(new Request('http://localhost:4321/admin/articles/new',{method:'POST',body:new URLSearchParams({title:'x'.repeat(180001)})})),e=>e instanceof ArticleValidationError&&e.status===413);
});


test('permanent deletion accepts archived articles only and preserves automation history',async()=>{
  const {db,sqlite}=database();
  try{
    const archived=await saveAdminArticle(db,sample({title:'Archive then delete'}),'draft');
    const draft=await saveAdminArticle(db,sample({title:'Keep this draft'}),'draft');
    const published=await saveAdminArticle(db,sample({title:'Keep this published article'}),'publish');
    sqlite.prepare("INSERT INTO article_social_covers(article_id,source_url,mime_type,image_bytes,created_at) VALUES (?,?,?,?,?)")
      .run(archived,'https://example.com/cover.png','image/png',Buffer.from([1]),'2027-01-01T00:00:00Z');
    sqlite.prepare("INSERT INTO automation_runs(id,day_ist,day_utc,week_ist,kind,mode,status,source_url,title_key,candidate_json,reserved_neurons,article_id,started_at) VALUES ('scheduled','2027-01-01','2027-01-01','2026-W53','news','draft','draft','https://example.com/official','test','{}',220,?,'2027-01-01T00:00:00Z')").run(archived);
    sqlite.prepare("INSERT INTO manual_generation_runs(id,day_ist,day_utc,kind,status,reserved_neurons,article_id,requested_at) VALUES ('manual','2027-01-01','2027-01-01','news','draft',220,?,'2027-01-01T00:00:00Z')").run(archived);
    for(const id of [archived,draft,published]) await assert.rejects(deleteArchivedArticle(db,id),e=>e instanceof ArticleValidationError&&e.status===409);
    assert.equal(sqlite.prepare("SELECT article_id FROM automation_runs WHERE id='scheduled'").get().article_id,archived);
    assert.equal(sqlite.prepare("SELECT article_id FROM manual_generation_runs WHERE id='manual'").get().article_id,archived);
    await archiveAdminArticle(db,archived);
    await deleteArchivedArticle(db,archived);
    assert.equal(await getAdminArticle(db,archived),null);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM article_sources WHERE article_id=?').get(archived).n,0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM article_social_covers WHERE article_id=?').get(archived).n,0);
    for(const table of ['automation_runs','manual_generation_runs']){
      const row=sqlite.prepare('SELECT article_id,status,reserved_neurons FROM '+table).get();
      assert.equal(row.article_id,null);
      assert.equal(row.status,'draft');
      assert.equal(row.reserved_neurons,220);
    }
    assert.equal((await getAdminArticle(db,draft)).row.status,'draft');
    assert.equal((await getAdminArticle(db,published)).row.status,'published');
    await assert.rejects(deleteArchivedArticle(db,archived),e=>e instanceof ArticleValidationError&&e.status===404);
    await assert.rejects(deleteArchivedArticle(db,"' OR 1=1"),e=>e instanceof ArticleValidationError&&e.status===404);
    assert.equal((await listAdminArticles(db)).total,2);
  }finally{sqlite.close();}
});

test('failed deletion rolls back automation foreign-key unlink and preserves sources',async()=>{
  const {db,sqlite}=database();
  try{
    const id=await saveAdminArticle(db,sample(),'draft');
    await archiveAdminArticle(db,id);
    sqlite.prepare("INSERT INTO manual_generation_runs(id,day_ist,day_utc,kind,status,reserved_neurons,article_id,requested_at) VALUES ('manual','2027-01-01','2027-01-01','news','draft',220,?,'2027-01-01T00:00:00Z')").run(id);
    sqlite.exec("CREATE TRIGGER block_delete BEFORE DELETE ON articles BEGIN SELECT RAISE(ABORT,'test failure'); END;");
    await assert.rejects(deleteArchivedArticle(db,id),/test failure/);
    assert.equal((await getAdminArticle(db,id)).row.status,'archived');
    assert.equal((await getAdminArticle(db,id)).sources.length,1);
    assert.equal(sqlite.prepare("SELECT article_id FROM manual_generation_runs WHERE id='manual'").get().article_id,id);
  }finally{sqlite.close();}
});
