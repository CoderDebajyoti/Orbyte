export const DEFAULT_SOCIAL_IMAGE = '/images/orbyte-social.png';

export function socialMetadata(page: URL, configuredSite?: URL, cover?: string, coverAlt?: string) {
  const base = configuredSite ?? page;
  const canonical = new URL(page.pathname, base).href;
  let image = new URL(DEFAULT_SOCIAL_IMAGE, base);
  let fallback = true;
  if (cover) {
    try {
      const candidate = new URL(cover, base);
      if (['http:', 'https:'].includes(candidate.protocol) && !candidate.username && !candidate.password) {
        image = candidate;
        fallback = false;
      }
    } catch { /* Use the branded fallback for an unusable cover URL. */ }
  }
  return { canonical, image: image.href, alt: fallback ? 'Orbyte logo and wordmark' : coverAlt || 'Article cover image', fallback };
}
