import {
  type AuthConfig,
  type RateLimitCheckResult,
  isTrustedSameOriginRequest,
} from './config.ts';
import { buildGitHubAuthorizeUrl, verifyGitHubAdminOAuthCallback } from './github.ts';
import {
  buildClearOAuthStateCookie,
  createOAuthTransaction,
  sanitizeAdminRedirectPath,
  verifyOAuthStateCookie,
} from './oauth-state.ts';
import {
  type AdminSession,
  createAdminSession,
  revokeAdminSession,
  validateAdminSession,
} from './session.ts';

export interface AdminDependencies {
  config: AuthConfig | null;
  db: D1Database | null;
  rateLimit: (request: Request) => Promise<RateLimitCheckResult>;
  fetchFn?: typeof fetch;
}

export type AdminRoute = 'login-page' | 'login' | 'callback' | 'api' | 'page';
export type AccessResult = { response: Response } | { session?: AdminSession };

export function classifyAdminRoute(pathname: string): AdminRoute | null {
  let path = pathname;
  try { path = decodeURIComponent(path); } catch { /* use original path */ }
  path = path.replace(/\/+$/, '') || '/';
  if (path === '/admin/login') return 'login-page';
  if (path === '/api/admin/auth/login') return 'login';
  if (path === '/api/admin/auth/callback') return 'callback';
  if (path === '/api/admin' || path.startsWith('/api/admin/')) return 'api';
  if (path === '/admin' || path.startsWith('/admin/')) return 'page';
  return null;
}

export function adminHeaders(initial?: HeadersInit): Headers {
  const headers = new Headers(initial);
  headers.set('Cache-Control', 'private, no-store, max-age=0');
  headers.set('Pragma', 'no-cache');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Content-Type-Options', 'nosniff');
  return headers;
}

export function withAdminHeaders(response: Response, authenticatedDocument = false): Response {
  const headers = adminHeaders(response.headers);
  // A no-referrer document makes browser form POSTs send Origin: null.
  // Permit same-origin referrers only on authenticated HTML documents.
  // OAuth callbacks, redirects, and APIs retain no-referrer.
  if (authenticatedDocument && !(response.status >= 300 && response.status < 400) &&
      headers.get('content-type')?.toLowerCase().includes('text/html')) {
    headers.set('Referrer-Policy', 'same-origin');
  }
  return new Response(response.body, {
    status: response.status, statusText: response.statusText,
    headers,
  });
}

function errorResponse(status: number, message: string, cookies: string[] = []): Response {
  const headers = adminHeaders({ 'Content-Type': 'text/plain; charset=utf-8' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(message, { status, headers });
}

export function methodNotAllowed(allow: string): Response {
  const headers = adminHeaders({ Allow: allow, 'Content-Type': 'text/plain; charset=utf-8' });
  return new Response('Method not allowed.', { status: 405, headers });
}

function redirect(location: string, cookies: string[] = [], status = 303): Response {
  const headers = adminHeaders({ Location: location });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status, headers });
}

function safeDestination(candidate: string | null | undefined): string {
  const safe = sanitizeAdminRedirectPath(candidate);
  return /^\/admin\/login(?:[/?]|$)/.test(safe) ? '/admin' : safe;
}

function signInPath(next = '/admin', error?: string): string {
  const params = new URLSearchParams({ next: safeDestination(next) });
  if (error) params.set('error', error);
  return '/admin/login?' + params.toString();
}

function canonical(config: AuthConfig, path: string): string {
  return new URL(path, config.appOrigin).toString();
}

export async function checkAdminAccess(
  request: Request, route: AdminRoute, deps: AdminDependencies
): Promise<AccessResult> {
  const { config, db } = deps;
  const url = new URL(request.url);
  // These two routes enforce their own independent security checks.
  if (route === 'login' || route === 'callback') return {};
  // The login page can show a generic configuration error without exposing bindings.
  if (route === 'login-page') {
    if (config && url.origin !== config.appOrigin) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return { response: errorResponse(403, 'Untrusted origin.') };
      }
      return { response: redirect(canonical(config, signInPath(url.searchParams.get('next') ?? '/admin')), [], 302) };
    }
    return {};
  }
  if (!config || !db) return { response: errorResponse(503, 'Admin access is not configured.') };
  if (url.origin !== config.appOrigin) {
    if (route === 'page' && (request.method === 'GET' || request.method === 'HEAD')) {
      return { response: redirect(canonical(config, safeDestination(url.pathname + url.search)), [], 302) };
    }
    return { response: errorResponse(403, 'Untrusted origin.') };
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      !isTrustedSameOriginRequest(request, config.appOrigin)) {
    return { response: errorResponse(403, 'Untrusted origin.') };
  }
  try {
    const result = await validateAdminSession({
      db, cookieHeader: request.headers.get('cookie'),
      sessionSecret: config.sessionSecret, expectedAdminId: config.adminGithubId,
      isSecureOrigin: config.isSecureOrigin,
    });
    if (result.authenticated) return { session: result.session };
    const cookies = result.clearCookieHeader ? [result.clearCookieHeader] : [];
    if (route === 'api') return { response: errorResponse(401, 'Authentication required.', cookies) };
    return { response: redirect(canonical(config, signInPath(url.pathname + url.search)), cookies, 302) };
  } catch {
    return { response: errorResponse(503, 'Admin access is temporarily unavailable.') };
  }
}

export async function startGitHubLogin(request: Request, deps: AdminDependencies): Promise<Response> {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  const { config, db } = deps;
  if (!config || !db) return errorResponse(503, 'Admin sign-in is not configured.');
  const url = new URL(request.url);
  const next = safeDestination(url.searchParams.get('next'));
  if (url.origin !== config.appOrigin) {
    const params = new URLSearchParams({ next });
    return redirect(canonical(config, '/api/admin/auth/login?' + params.toString()), [], 302);
  }
  try {
    if (!(await deps.rateLimit(request)).allowed) return errorResponse(429, 'Please try again later.');
    const tx = await createOAuthTransaction({
      sessionSecret: config.sessionSecret, isSecureOrigin: config.isSecureOrigin, nextPath: next,
    });
    return redirect(buildGitHubAuthorizeUrl({
      clientId: config.githubClientId, redirectUri: config.githubCallbackUrl,
      state: tx.state, codeChallenge: tx.codeChallenge,
    }), [tx.setCookieHeader], 302);
  } catch {
    return errorResponse(503, 'Admin sign-in is temporarily unavailable.');
  }
}

export async function finishGitHubLogin(request: Request, deps: AdminDependencies): Promise<Response> {
  const { config, db } = deps;
  const url = new URL(request.url);
  const clear = buildClearOAuthStateCookie(config?.isSecureOrigin ?? url.protocol === 'https:');
  const fail = (reason: string) => redirect(config
    ? canonical(config, signInPath('/admin', reason))
    : signInPath('/admin', reason), [clear]);
  if (request.method !== 'GET') return errorResponse(405, 'Method not allowed.', [clear]);
  if (!config || !db) return errorResponse(503, 'Admin sign-in is not configured.', [clear]);
  if (url.origin !== config.appOrigin) return errorResponse(403, 'Untrusted callback origin.', [clear]);
  try {
    if (!(await deps.rateLimit(request)).allowed) return errorResponse(429, 'Please try again later.', [clear]);
    if (url.searchParams.has('error')) return fail('denied');
    const codes = url.searchParams.getAll('code');
    const states = url.searchParams.getAll('state');
    if (codes.length !== 1 || !codes[0] || codes[0].length > 512 || states.length !== 1) {
      return fail('invalid');
    }
    const verified = await verifyOAuthStateCookie({
      cookieHeader: request.headers.get('cookie'), queryState: states[0],
      sessionSecret: config.sessionSecret, isSecureOrigin: config.isSecureOrigin,
    });
    if (!verified.valid) return fail('invalid');
    const identity = await verifyGitHubAdminOAuthCallback({
      config, code: codes[0], codeVerifier: verified.codeVerifier, fetchFn: deps.fetchFn,
    });
    if (!identity.authorized) return fail('forbidden');
    const cookieHeader = request.headers.get('cookie');
    await revokeAdminSession({ db, cookieHeader, sessionSecret: config.sessionSecret,
      isSecureOrigin: config.isSecureOrigin });
    const session = await createAdminSession({
      db, adminId: identity.adminId, sessionSecret: config.sessionSecret,
      isSecureOrigin: config.isSecureOrigin, userAgent: request.headers.get('user-agent'),
    });
    return redirect(canonical(config, safeDestination(verified.nextPath)), [clear, session.setCookieHeader]);
  } catch {
    return fail('unavailable');
  }
}

export async function logoutAdmin(request: Request, deps: AdminDependencies): Promise<Response> {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  const { config, db } = deps;
  if (!config || !db) return errorResponse(503, 'Admin access is not configured.');
  if (new URL(request.url).origin !== config.appOrigin ||
      !isTrustedSameOriginRequest(request, config.appOrigin)) return errorResponse(403, 'Untrusted origin.');
  try {
    const { clearCookieHeader } = await revokeAdminSession({
      db, cookieHeader: request.headers.get('cookie'), sessionSecret: config.sessionSecret,
      isSecureOrigin: config.isSecureOrigin,
    });
    return redirect(canonical(config, '/admin/login'), [clearCookieHeader]);
  } catch {
    return errorResponse(503, 'Logout could not be completed. Please try again.');
  }
}
