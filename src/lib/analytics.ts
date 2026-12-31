// First-party aggregate analytics. Never store IP, user-agent, cookies, query strings,
// referrers, session IDs, unique visitor estimates or raw event records.
export const DAILY_PAGE_VIEW_CAP = 5000;
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BOT_UA = /bot|crawler|spider|scrap|preview|facebookexternalhit|headless|curl|wget|python-requests|go-http-client|postmanruntime|slackbot|discordbot|linkedinbot|twitterbot|lighthouse|phantomjs/i;
export type PublicPage = {kind:'home'|'activity'} | {kind:'article';slug:string};
interface DailyRow { day:string; page_views:number; home_views:number; activity_views:number; article_views:number; article_counts:string }
interface ArticleTitle { slug:string; title:string; status:string; is_demonstration:number }
export interface AnalyticsDay { day:string; views:number; articleViews:number; capped:boolean }
export interface PopularArticle { slug:string; title:string; views:number; published:boolean }
export interface AnalyticsDashboard {
  days: AnalyticsDay[];
  pageViews:number;
  articleViews:number;
  homeViews:number;
  activityViews:number;
  cappedDays:number;
  popularArticles:PopularArticle[];
}

export function dayInIndia(date = new Date()):string {
  return new Date(date.getTime()+IST_OFFSET_MS).toISOString().slice(0,10);
}

export function publicNavigationPage(request:Request):PublicPage|null {
  if(request.method!=='GET')return null;
  const headers=request.headers;
  // Only modern browser top-level HTML navigations; never API calls, assets, bots,
  // link previews, prefetch/prerender or HEAD. Header checks are heuristic, not bot proof.
  if(headers.get('sec-fetch-mode')!=='navigate'||headers.get('sec-fetch-dest')!=='document'||
     !headers.get('accept')?.toLowerCase().includes('text/html'))return null;
  const ua=headers.get('user-agent');
  if(!ua||BOT_UA.test(ua)||/prefetch|prerender/i.test((headers.get('purpose')??'')+' '+(headers.get('sec-purpose')??'')))return null;
  if(headers.get('dnt')==='1'||headers.get('sec-gpc')==='1')return null;
  // Exclude logged-in admin's own public browsing. Inspect cookie names only, not values.
  if((headers.get('cookie')??'').split(';').some(part=>{
    const name=part.split('=',1)[0].trim();return name==='orbyte_session'||name==='__Host-orbyte_session';
  }))return null;
  const path=new URL(request.url).pathname.replace(/\/$/,'')||'/';
  if(path==='/')return {kind:'home'};
  if(path==='/activity')return {kind:'activity'};
  const match=/^\/articles\/([^/]+)$/.exec(path);
  if(match&&match[1].length<=120&&SLUG.test(match[1]))return {kind:'article',slug:match[1]};
  return null;
}

export function successfulPublicDocument(response:Response):boolean {
  return response.status===200&&Boolean(response.headers.get('content-type')?.toLowerCase().includes('text/html'));
}

/** Exactly one capped atomic day-row update per eligible navigation.
 * The article guard excludes unpublished, archived and demonstration content even if a route is spoofed.
 * No public ingestion endpoint is exposed.
 */
export async function recordPageView(db:D1Database,page:PublicPage,date=new Date()):Promise<boolean> {
  const slug=page.kind==='article'?page.slug:null;
  if(slug!==null&&(!SLUG.test(slug)||slug.length>120))return false;
  const home=Number(page.kind==='home'),activity=Number(page.kind==='activity'),article=Number(page.kind==='article');
  const map=slug===null?'{}':JSON.stringify({[slug]:1});
  const path=slug===null?'$.unused':'$.'+slug;
  const result=await db.prepare(`INSERT INTO analytics_daily(day,page_views,home_views,activity_views,article_views,article_counts)
    SELECT ?,1,?,?,?,? WHERE (? IS NULL OR EXISTS(
      SELECT 1 FROM articles WHERE slug=? AND status='published' AND is_demonstration=0
    ))
    ON CONFLICT(day) DO UPDATE SET
      page_views=analytics_daily.page_views+1,
      home_views=analytics_daily.home_views+excluded.home_views,
      activity_views=analytics_daily.activity_views+excluded.activity_views,
      article_views=analytics_daily.article_views+excluded.article_views,
      article_counts=CASE WHEN excluded.article_views=1 THEN json_set(
        analytics_daily.article_counts,?,COALESCE(json_extract(analytics_daily.article_counts,?),0)+1
      ) ELSE analytics_daily.article_counts END
    WHERE analytics_daily.page_views < ?`)
    .bind(dayInIndia(date),home,activity,article,map,slug,slug,path,path,DAILY_PAGE_VIEW_CAP).run();
  return Number(result.meta?.changes??0)>0;
}

/** Date-bounded reads, no per-view logs. The admin page authorizes access before calling here. */
export async function getAnalyticsDashboard(db:D1Database,range:7|30=7,date=new Date()):Promise<AnalyticsDashboard> {
  const end=dayInIndia(date),start=dayInIndia(new Date(date.getTime()-(range-1)*DAY_MS));
  const rows=(await db.prepare('SELECT day,page_views,home_views,activity_views,article_views,article_counts FROM analytics_daily WHERE day BETWEEN ? AND ? ORDER BY day ASC LIMIT 30').bind(start,end).all<DailyRow>()).results??[];
  const byDay=new Map(rows.map(row=>[row.day,row]));
  const days:Array<AnalyticsDay>=Array.from({length:range},(_,i)=>{
    const day=dayInIndia(new Date(date.getTime()-(range-1-i)*DAY_MS));
    const row=byDay.get(day);
    return {day,views:row?.page_views??0,articleViews:row?.article_views??0,capped:(row?.page_views??0)>=DAILY_PAGE_VIEW_CAP};
  });
  const totals=rows.reduce((sum,row)=>({pageViews:sum.pageViews+row.page_views,homeViews:sum.homeViews+row.home_views,activityViews:sum.activityViews+row.activity_views,articleViews:sum.articleViews+row.article_views}),{pageViews:0,homeViews:0,activityViews:0,articleViews:0});
  const counts=new Map<string,number>();
  for(const row of rows){
    const map:unknown=JSON.parse(row.article_counts);
    if(!map||typeof map!=='object'||Array.isArray(map))continue;
    for(const [slug,n] of Object.entries(map)){
      if(SLUG.test(slug)&&slug.length<=120&&typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=DAILY_PAGE_VIEW_CAP)counts.set(slug,(counts.get(slug)??0)+n);
    }
  }
  const leading=[...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,10);
  const titles=leading.length?(await db.prepare('SELECT slug,title,status,is_demonstration FROM articles WHERE slug IN ('+leading.map(()=>'?').join(',')+')').bind(...leading.map(([slug])=>slug)).all<ArticleTitle>()).results??[]:[];
  const lookup=new Map(titles.map(article=>[article.slug,article]));
  const popularArticles=leading.map(([slug,views])=>{
    const article=lookup.get(slug);
    return {slug,views,title:article?.title??slug,published:article?.status==='published'&&article.is_demonstration===0};
  });
  return {...totals,days,cappedDays:days.filter(day=>day.capped).length,popularArticles};
}
