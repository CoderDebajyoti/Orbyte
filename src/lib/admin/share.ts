/** Build manual share-composer links for an already-published public article. */
export function articleShareLinks(origin: string | undefined, article: { slug: string; title: string; status: string }) {
  if (!origin || article.status !== 'published' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) return null;
  let base: URL;
  try { base = new URL(origin); } catch { return null; }
  const host = base.hostname.toLowerCase();
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash ||
      !host.includes('.') || /^[0-9.]+$/.test(host) || /\.(localhost|local|test|invalid|example|internal|lan|home)\.?$/.test(host)) return null;
  const articleUrl = new URL('/articles/' + article.slug, base).href;
  const x = new URL('https://twitter.com/intent/tweet');
  x.searchParams.set('text', article.title);
  x.searchParams.set('url', articleUrl);
  const linkedin = new URL('https://www.linkedin.com/sharing/share-offsite/');
  linkedin.searchParams.set('url', articleUrl);
  return { articleUrl, x: x.href, linkedin: linkedin.href };
}
