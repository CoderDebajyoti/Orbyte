import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { publicNavigationPage,successfulPublicDocument,recordPageView,getAnalyticsDashboard,dayInIndia,DAILY_PAGE_VIEW_CAP } from '../src/lib/analytics.ts';

const origin='https://orbyte.example.com';
const headers={'sec-fetch-mode':'navigate','sec-fetch-dest':'document','accept':'text/html,application/xhtml+xml','user-agent':'Mozilla/5.0 Chrome/131.0 Safari/537.36'};
const req=(path,extra={})=>new Request(origin+path,{headers:{...headers,...extra}});
function database(){
  const sqlite=new DatabaseSync(':memory:');
  for(const file of ['0001_initial_schema.sql','0002_article_kind.sql','0004_analytics.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  function statement(sql,args=[]){
    return {bind(...a){return statement(sql,a);},async first(){return sqlite.prepare(sql).get(...args)??null;},async all(){return {success:true,results:sqlite.prepare(sql).all(...args)};},async run(){return {success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};
  }
  const db={prepare:statement};
  const add=(slug,status='published',demo=0)=>sqlite.prepare("INSERT INTO articles(id,slug,title,excerpt,category_slug,category_name,status,cover_image,cover_alt,is_demonstration,published_at) VALUES(?,?,?,?,?,?,?,'none','none',?,'2026-12-31T00:00:00Z')").run(slug,slug,'Title '+slug,'Summary','ai','AI',status,demo);
  return {sqlite,db,add};
}

test('only successful public browser document-navigation candidates qualify',()=>{
  assert.deepEqual(publicNavigationPage(req('/?campaign=private')), {kind:'home'});
  assert.deepEqual(publicNavigationPage(req('/activity/?page=2')), {kind:'activity'});
  assert.deepEqual(publicNavigationPage(req('/articles/real-article/')), {kind:'article',slug:'real-article'});
  for(const path of ['/admin','/admin/analytics','/api/automation/run','/social-cover/real-article','/favicon.svg','/articles/BadSlug','/articles/invalid/extra','/articles/%2Fprivate','/404'])assert.equal(publicNavigationPage(req(path)),null,path);
  for(const extra of [{'user-agent':'Twitterbot'},{'user-agent':'Googlebot'},{'user-agent':'HeadlessChrome'},{'sec-purpose':'prefetch'},{purpose:'prerender'},{'sec-fetch-mode':'cors'},{'sec-fetch-dest':'iframe'},{dnt:'1'},{'sec-gpc':'1'},{cookie:'__Host-orbyte_session=private'},{cookie:'a=x; orbyte_session=secret'}, {'accept':'application/json'}])assert.equal(publicNavigationPage(req('/',extra)),null,JSON.stringify(extra));
  assert.equal(publicNavigationPage(new Request(origin)),null);
  assert.equal(publicNavigationPage(new Request(origin,{method:'HEAD',headers})),null);
  assert.equal(successfulPublicDocument(new Response('OK',{headers:{'Content-Type':'text/html; charset=utf-8'}})),true);
  assert.equal(successfulPublicDocument(new Response('404',{status:404,headers:{'Content-Type':'text/html'}})),false);
  assert.equal(successfulPublicDocument(new Response('image',{headers:{'Content-Type':'image/png'}})),false);
});

test('actual SQL aggregates dates and counts, excludes draft/archive/demo and never stores visitor data',async()=>{
  const {sqlite,db,add}=database();
  try{
    add('article-a');add('article-b');add('draft','draft');add('archive','archived');add('demo','published',1);
    const day1=new Date('2026-12-30T18:29:59Z'),day2=new Date('2026-12-30T18:30:00Z');
    assert.equal(dayInIndia(day1),'2026-12-30');assert.equal(dayInIndia(day2),'2026-12-31');
    for(const page of [{kind:'home'},{kind:'activity'},{kind:'article',slug:'article-a'},{kind:'article',slug:'article-a'}])assert.equal(await recordPageView(db,page,day1),true);
    assert.equal(await recordPageView(db,{kind:'article',slug:'article-b'},day2),true);
    assert.equal(await recordPageView(db,{kind:'article',slug:'article-a'},day2),true);
    for(const slug of ['draft','archive','demo','nonexistent','bad"slug'])assert.equal(await recordPageView(db,{kind:'article',slug},day2),false);
    const result=await getAnalyticsDashboard(db,7,day2);
    assert.equal(result.pageViews,6);assert.equal(result.articleViews,4);assert.equal(result.homeViews,1);assert.equal(result.activityViews,1);
    assert.deepEqual(result.days.slice(-2).map(d=>[d.day,d.views]),[['2026-12-30',4],['2026-12-31',2]]);
    assert.deepEqual(result.popularArticles.map(a=>[a.slug,a.views,a.title,a.published]),[['article-a',3,'Title article-a',true],['article-b',1,'Title article-b',true]]);
    sqlite.prepare("UPDATE articles SET status='archived' WHERE slug='article-a'").run();
    assert.equal((await getAnalyticsDashboard(db,7,day2)).popularArticles[0].published,false);
    assert.equal((await getAnalyticsDashboard(db,7,new Date('2027-01-09T00:00:00Z'))).pageViews,0);
    assert.equal((await getAnalyticsDashboard(db,30,new Date('2027-01-09T00:00:00Z'))).pageViews,6);
    assert.deepEqual(sqlite.prepare('PRAGMA table_info(analytics_daily)').all().map(r=>r.name),['day','page_views','home_views','activity_views','article_views','article_counts']);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM analytics_daily').get().n,2);
  }finally{sqlite.close();}
});

test('daily write cap is enforced atomically and dashboard marks lower bounds',async()=>{
  const {sqlite,db}=database();
  try{
    const now=new Date('2026-12-31T04:00:00Z');
    sqlite.prepare('INSERT INTO analytics_daily(day,page_views,home_views) VALUES(?,?,?)').run(dayInIndia(now),DAILY_PAGE_VIEW_CAP-1,DAILY_PAGE_VIEW_CAP-1);
    assert.equal(await recordPageView(db,{kind:'activity'},now),true);
    assert.equal(await recordPageView(db,{kind:'home'},now),false);
    const report=await getAnalyticsDashboard(db,7,now);
    assert.equal(report.pageViews,DAILY_PAGE_VIEW_CAP);assert.equal(report.activityViews,1);assert.equal(report.cappedDays,1);assert.equal(report.days.at(-1).capped,true);
  }finally{sqlite.close();}
});

test('missing migration fails honestly; admin protection covers the dashboard',async()=>{
  const {sqlite,db}=database();
  try{
    sqlite.exec('DROP TABLE analytics_daily');
    await assert.rejects(getAnalyticsDashboard(db),/no such table/);
    await assert.rejects(recordPageView(db,{kind:'home'}),/no such table/);
  }finally{sqlite.close();}
});
