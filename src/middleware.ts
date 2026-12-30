import { defineMiddleware } from 'astro:middleware';
import { classifyAdminRoute, checkAdminAccess, withAdminHeaders } from './lib/auth/admin-http.ts';
import { readAdminRuntime } from './lib/auth/admin-runtime.ts';

export const onRequest = defineMiddleware(async (context, next) => {
  const route = classifyAdminRoute(context.url.pathname);
  if (!route) return next();
  const decision = await checkAdminAccess(context.request, route, readAdminRuntime());
  if ('response' in decision) return decision.response;
  context.locals.adminSession = decision.session;
  return withAdminHeaders(await next(), route === 'page' && Boolean(decision.session));
});
