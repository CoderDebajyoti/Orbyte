import { defineMiddleware } from 'astro:middleware';
import { classifyAdminRoute, checkAdminAccess, withAdminHeaders } from './lib/auth/admin-http.ts';
import { readAdminRuntime } from './lib/auth/admin-runtime.ts';
import { getD1Database } from './lib/db.ts';
import { publicNavigationPage,recordPageView,successfulPublicDocument } from './lib/analytics.ts';

export const onRequest = defineMiddleware(async (context, next) => {
  const route = classifyAdminRoute(context.url.pathname);
  if (!route) {
    const page = publicNavigationPage(context.request);
    const response = await next();
    if (page && successfulPublicDocument(response)) {
      // Analytics must fail open: an unavailable/missing analytics table cannot break the publication.
      try {
        const db = getD1Database();
        if (db) await recordPageView(db,page);
      } catch { /* no analytics diagnostics or request data exposed to the visitor */ }
    }
    return response;
  }
  const decision = await checkAdminAccess(context.request, route, readAdminRuntime());
  if ('response' in decision) return decision.response;
  context.locals.adminSession = decision.session;
  return withAdminHeaders(await next(), route === 'page' && Boolean(decision.session));
});
