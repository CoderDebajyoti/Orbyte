export const DEFAULT_SOCIAL_IMAGE = '/images/orbyte-social.png';
const PIB_BRICS_PHOTO = 'https://static.pib.gov.in/WriteReadData/userfiles/image/image003UY3B.jpg';
const PIB_BRICS_ASSET = '/images/social/pib-brics-communications-2026-08-21.jpg';

export function socialMetadata(page: URL, configuredSite?: URL, cover?: string, coverAlt?: string) {
  const base = configuredSite ?? page;
  const canonical = new URL(page.pathname, base).href;
  let image = new URL(DEFAULT_SOCIAL_IMAGE, base);
  let fallback = true;
  // Only point crawlers at a generated cover when its matching PNG is stored.
  if (cover && (!cover.startsWith('/editorial-cover/') || new URL(cover,base).searchParams.get('format')==='png')) {
    try {
      const candidate = new URL(cover, base);
      if (['http:', 'https:'].includes(candidate.protocol) && !candidate.username && !candidate.password) {
        image = candidate;
        fallback = false;
      }
    } catch { /* Use the branded fallback for an unusable cover URL. */ }
  }
  const dimensions = fallback ? { width: 1200, height: 630, type: 'image/png' } :
    image.pathname.startsWith('/editorial-cover/') ? { width:1200,height:675,type:'image/png' } :
    image.pathname === PIB_BRICS_ASSET ? { width: 624, height: 416, type: 'image/jpeg' } : undefined;
  return { canonical, image: image.href, alt: fallback ? 'Orbyte logo and wordmark' : coverAlt || 'Article cover image', fallback, dimensions };
}


// Only first-party PIB raster photos are proxied; never fetch arbitrary cover URLs.
export function officialPibCover(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.hostname !== 'static.pib.gov.in' ||
        u.username || u.password || u.port || u.search || u.hash ||
        !/^\/WriteReadData\/[A-Za-z0-9_./-]+\.(?:jpe?g|png|webp)$/i.test(u.pathname)) return null;
    return u;
  } catch { return null; }
}

// The second approved origin is Wikimedia Commons, restricted to raster
// photographs on its canonical upload host; never proxy arbitrary URLs.
export function commonsCover(raw:string): URL|null {
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||!['upload.wikimedia.org','thumb.wikimedia.org'].includes(u.hostname)||u.username||u.password||u.port||u.search||u.hash||
       !/^\/wikipedia\/commons\/(?:thumb\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\/\d+px-[^/]+|[a-f0-9]\/[a-f0-9]{2}\/[^/]+)\.jpe?g$/i.test(u.pathname)||u.href.length>2048)return null;
    return u;
  }catch{return null;}
}
export function allowedSourceCover(raw:string){return officialPibCover(raw)??commonsCover(raw);}
export function commonsAttribution(cover:string,credit?:string){
  if(!commonsCover(cover)||!credit)return null;
  const parts=credit.split(' · ');
  if(parts.length!==4)return null;
  const [creator,license,source,licenseUrl]=parts;
  try {
    const s=new URL(source),l=new URL(licenseUrl);
    if(s.protocol!=='https:'||s.hostname!=='commons.wikimedia.org'||!s.pathname.startsWith('/wiki/File:')||s.username||s.password||s.port||s.search||s.hash||
      l.protocol!=='https:'||l.hostname!=='creativecommons.org'||l.username||l.password||l.port||l.search||l.hash||
      !/^\/(?:licenses\/by(?:-sa)?\/[34]\.0|publicdomain\/zero\/1\.0)\/$/.test(l.pathname))return null;
    return {creator,license,source:s.href,licenseUrl:l.href};
  }catch{return null;}
}
export function socialCoverPath(slug: string, cover: string, updatedAt?: string): string {
  if (cover === PIB_BRICS_PHOTO) return PIB_BRICS_ASSET;
  if (!allowedSourceCover(cover) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return cover;
  const version = updatedAt ? '?v=' + encodeURIComponent(updatedAt) : '';
  return '/social-cover/' + slug + version;
}

const MAX_PREVIEW_BYTES = 3_000_000;
export async function fetchSourceCover(raw: string, fetcher: typeof fetch = fetch): Promise<Response | null> {
  const source = allowedSourceCover(raw);
  if (!source) return null;
  try {
    const response = await fetcher(source.href, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { Accept: 'image/jpeg,image/png,image/webp' } });
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok || !response.body || !['image/jpeg','image/png','image/webp'].includes(mime ?? '') ||
        Number(response.headers.get('content-length') ?? 0) > MAX_PREVIEW_BYTES) return null;
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PREVIEW_BYTES) { await reader.cancel(); return null; }
      parts.push(value);
    }
    const buffer = new ArrayBuffer(size);
    const bytes = new Uint8Array(buffer);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    const jpeg = size >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const png = size >= 8 && [137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n);
    const webp = size >= 12 && String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
    if (!(mime === 'image/jpeg' && jpeg || mime === 'image/png' && png || mime === 'image/webp' && webp)) return null;
    return new Response(buffer,{headers:{'Content-Type':mime!, 'Cache-Control':'public, max-age=3600, s-maxage=86400','X-Content-Type-Options':'nosniff'}});
  } catch { return null; }
}

// Backwards-compatible PIB-only helper for existing callers/tests.
export async function fetchPibCover(raw:string,fetcher:typeof fetch=fetch){return officialPibCover(raw)?fetchSourceCover(raw,fetcher):null;}
