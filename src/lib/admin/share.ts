type ShareArticle = { slug: string; title: string; status: string; excerpt?: string };

const clean = (value: string) => value.trim().replace(/\s+/gu, ' ');
// Conservatively count non-ASCII characters as two; reserve space for X's URL.
const weight = (value: string) => Array.from(value).reduce((n, c) => n + (c.codePointAt(0)! < 128 ? 1 : 2), 0);
function clip(value: string, limit: number): string {
  if (limit <= 0) return '';
  if (weight(value) <= limit) return value;
  let output = '';
  for (const c of value) {
    if (weight(output + c + '…') > limit) break;
    output += c;
  }
  const boundary = output.lastIndexOf(' ');
  if (boundary > Math.max(0, output.length - 20)) output = output.slice(0, boundary);
  return output.trimEnd() + '…';
}

/** Build manual share-composer links for an already-published public article. */
export function articleShareLinks(origin: string | undefined, article: ShareArticle) {
  if (!origin || article.status !== 'published' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) return null;
  let base: URL;
  try { base = new URL(origin); } catch { return null; }
  const host = base.hostname.toLowerCase();
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash ||
      !host.includes('.') || /^[0-9.]+$/.test(host) || /\.(localhost|local|test|invalid|example|internal|lan|home)\.?$/.test(host)) return null;
  const articleUrl = new URL('/articles/' + article.slug, base).href;
  const x = new URL('https://twitter.com/intent/tweet');
  const title = clean(article.title);
  const description = clean(article.excerpt ?? '');
  const headline = clip(title, 254);
  const body = clip(description, 254 - weight(headline) - 2);
  const xCaption = [headline, body].filter(Boolean).join('\n\n');
  const linkedinCaption = [title, description, articleUrl].filter(Boolean).join('\n\n');
  x.searchParams.set('text', xCaption);
  x.searchParams.set('url', articleUrl);
  const linkedin = new URL('https://www.linkedin.com/sharing/share-offsite/');
  linkedin.searchParams.set('url', articleUrl);
  const whatsapp = new URL('https://wa.me/');
  whatsapp.searchParams.set('text', [title,articleUrl].filter(Boolean).join('\n\n'));
  return { articleUrl, x: x.href, linkedin: linkedin.href, linkedinCaption, whatsapp: whatsapp.href };
}

/** Preserve the article URL in a photo-post caption and attribute a detached cover. */
export function linkedinPhotoCaption(title:string,description:string,articleUrl:string,credit:string){
  return [clean(title),clean(description),clean(credit)?'Image credit: '+clean(credit):'',articleUrl].filter(Boolean).join('\n\n');
}
