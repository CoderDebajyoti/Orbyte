import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export const env = {};' };
    }
    return nextResolve(specifier, context);
  },
});

const http = await import('../src/lib/auth/admin-http.ts');
const oauth = await import('../src/lib/auth/oauth-state.ts');
const session = await import('../src/lib/auth/session.ts');
const origin = 'https://orbyte.example';
const config = {
  githubClientId: 'test-client',
  githubClientSecret: 'test-client-secret',
  adminGithubId: '123',
  sessionSecret: '0123456789abcdef0123456789abcdef_secret_key',
  appOrigin: origin,
  isSecureOrigin: true,
  githubCallbackUrl: origin + '/api/admin/auth/callback',
};
function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_initial_schema.sql', import.meta.url), 'utf8'));
  return {
    sqlite,
    db: {
      prepare(sql) {
        let args = [];
        return {
          bind(...a) { args = a; return this; },
          async first() { return sqlite.prepare(sql).get(...args) ?? null; },
          async run() { return { success: true, meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }; },
        };
      },
    },
  };
}
function request(path, init = {}) { return new Request(origin + path, init); }
function cookiePart(header) { return header.split(';')[0]; }
function deps(db, overrides = {}) {
  return { config, db, rateLimit: async () => ({ allowed: true, unavailable: false }), ...overrides };
}
function fetchFor(id) {
  return async (url, init) => {
    if (String(url).includes('/access_token')) {
      assert.equal(init.method, 'POST');
      const body = JSON.parse(init.body);
      assert.equal(body.redirect_uri, config.githubCallbackUrl);
      assert.equal(typeof body.code_verifier, 'string');
      return Response.json({ token_type: 'bearer', access_token: 'mock-token-not-for-storage' });
    }
    assert.equal(init.headers.Authorization, 'Bearer mock-token-not-for-storage');
    return Response.json({ id, login: 'mock-user' });
  };
}
async function transaction() {
  return oauth.createOAuthTransaction({sessionSecret: config.sessionSecret, isSecureOrigin: true, nextPath: '/admin'});
}
function callback(tx, path) {
  return request(path ?? '/api/admin/auth/callback?code=mock-code&state=' + encodeURIComponent(tx.state), {headers: {cookie: cookiePart(tx.setCookieHeader)}});
}
const count = sqlite => Number(sqlite.prepare('SELECT COUNT(*) AS n FROM admin_sessions').get().n);

test('admin scope is exact, public routes remain untouched', () => {
  assert.equal(http.classifyAdminRoute('/'), null);
  assert.equal(http.classifyAdminRoute('/articles/story'), null);
  assert.equal(http.classifyAdminRoute('/administrator'), null);
  assert.equal(http.classifyAdminRoute('/admin'), 'page');
  assert.equal(http.classifyAdminRoute('/admin/login/'), 'login-page');
  assert.equal(http.classifyAdminRoute('/api/admin/auth/login'), 'login');
  assert.equal(http.classifyAdminRoute('/api/admin/auth/callback/'), 'callback');
  assert.equal(http.classifyAdminRoute('/api/admin/auth/logout'), 'api');
  assert.equal(http.classifyAdminRoute('/%61dmin'), 'page');
  assert.equal(http.classifyAdminRoute('/api/admin/auth/login/other'), 'api');
});

test('protected pages and API fail closed without config/session; canonical origin is enforced', async () => {
  const {db, sqlite} = database();
  try {
    const absent = await http.checkAdminAccess(request('/admin'), 'page', deps(db, {config: null}));
    assert.equal(absent.response.status, 503);
    const page = await http.checkAdminAccess(request('/admin'), 'page', deps(db));
    assert.equal(page.response.status, 302);
    assert.equal(new URL(page.response.headers.get('location')).pathname, '/admin/login');
    assert.match(page.response.headers.get('cache-control'), /no-store/);
    const api = await http.checkAdminAccess(request('/api/admin/items'), 'api', deps(db));
    assert.equal(api.response.status, 401);
    const bad = await http.checkAdminAccess(new Request('http://127.0.0.1:4321/admin'), 'page', deps(db));
    assert.equal(bad.response.headers.get('location'), origin + '/admin');
    const valid = await session.createAdminSession({db, adminId: '123', sessionSecret: config.sessionSecret, isSecureOrigin: true});
    const approved = await http.checkAdminAccess(request('/admin', {headers: {cookie: cookiePart(valid.setCookieHeader)}}), 'page', deps(db));
    assert.equal(approved.session.adminId, '123');
    const crossOrigin = await http.checkAdminAccess(request('/api/admin/items', {method: 'POST', headers: {origin: 'https://evil.example', cookie: cookiePart(valid.setCookieHeader)}}), 'api', deps(db));
    assert.equal(crossOrigin.response.status, 403);
  } finally { sqlite.close(); }
});

test('login creates PKCE state on canonical origin and applies rate limit', async () => {
  const {db, sqlite} = database();
  try {
    const res = await http.startGitHubLogin(request('/api/admin/auth/login?next=https://evil.example'), deps(db));
    assert.equal(res.status, 302);
    const url = new URL(res.headers.get('location'));
    assert.equal(url.origin, 'https://github.com');
    assert.equal(url.searchParams.get('redirect_uri'), config.githubCallbackUrl);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.has('scope'), false);
    assert.match(res.headers.get('set-cookie'), /HttpOnly/);
    const canonical = await http.startGitHubLogin(new Request('http://127.0.0.1:4321/api/admin/auth/login'), deps(db));
    assert.equal(new URL(canonical.headers.get('location')).origin, origin);
    assert.equal(canonical.headers.has('set-cookie'), false);
    assert.equal((await http.startGitHubLogin(request('/api/admin/auth/login'), deps(db, { rateLimit: async () => ({allowed: false, unavailable: false}) }))).status, 429);
  } finally { sqlite.close(); }
});

test('callback rejects invalid state, duplicate fields, denied and non-admin identity and always clears state', async () => {
  const {db, sqlite} = database();
  try {
    const tx = await transaction();
    const cases = [
      callback(tx, '/api/admin/auth/callback?code=x&state=wrong'),
      callback(tx, '/api/admin/auth/callback?code=x&code=y&state=' + tx.state),
      callback(tx, '/api/admin/auth/callback?error=access_denied&state=' + tx.state),
      callback(tx),
    ];
    for (const req of cases) {
      const res = await http.finishGitHubLogin(req, deps(db, {fetchFn: fetchFor(999)}));
      assert.equal(res.status, 303);
      assert.match(res.headers.get('location'), /\/admin\/login/);
      assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
      assert.equal(res.headers.getSetCookie().length, 1);
      assert.equal(count(sqlite), 0);
    }
    const broken = await http.finishGitHubLogin(callback(tx), deps(db, {config: null}));
    assert.equal(broken.status, 503);
    assert.match(broken.headers.get('set-cookie'), /Max-Age=0/);
  } finally { sqlite.close(); }
});

test('successful OAuth creates a hashed local session, keeps both cookies and never exposes access token', async () => {
  const {db, sqlite} = database();
  try {
    const tx = await transaction();
    const result = await http.finishGitHubLogin(callback(tx), deps(db, {fetchFn: fetchFor(123)}));
    assert.equal(result.status, 303);
    assert.equal(result.headers.get('location'), origin + '/admin');
    const headers = http.withAdminHeaders(result).headers;
    const cookies = headers.getSetCookie();
    assert.equal(cookies.length, 2);
    assert.match(cookies[0], /Max-Age=0/);
    assert.match(cookies[1], /__Host-orbyte_session=/);
    assert.match(cookies[1], /HttpOnly/);
    assert.match(cookies[1], /Secure/);
    assert.equal(cookies.join('').includes('mock-token'), false);
    assert.equal(count(sqlite), 1);
    const row = sqlite.prepare('SELECT id, admin_id FROM admin_sessions').get();
    assert.match(row.id, /^[a-f0-9]{64}$/);
    assert.equal(row.admin_id, '123');
    const access = await http.checkAdminAccess(request('/admin', {headers: {cookie: cookiePart(cookies[1])}}), 'page', deps(db));
    assert.equal(access.session.adminId, '123');
  } finally { sqlite.close(); }
});

test('logout rejects GET and cross-origin attempts, revokes only the selected session', async () => {
  const {db, sqlite} = database();
  try {
    const a = await session.createAdminSession({db, adminId:'123', sessionSecret:config.sessionSecret, isSecureOrigin:true});
    const b = await session.createAdminSession({db, adminId:'123', sessionSecret:config.sessionSecret, isSecureOrigin:true});
    const cookie = cookiePart(a.setCookieHeader);
    const url = '/api/admin/auth/logout';
    assert.equal((await http.logoutAdmin(request(url), deps(db))).status, 405);
    assert.equal((await http.logoutAdmin(request(url, {method:'POST', headers:{origin:'https://evil.example',cookie}}), deps(db))).status, 403);
    assert.equal(count(sqlite), 2);
    const logout = await http.logoutAdmin(request(url, {method:'POST', headers:{origin,cookie}}), deps(db));
    assert.equal(logout.status, 303);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal(count(sqlite), 1);
    const result = await http.checkAdminAccess(request('/admin', {headers:{cookie:cookiePart(b.setCookieHeader)}}), 'page', deps(db));
    assert.equal(result.session.adminId, '123');
  } finally { sqlite.close(); }
});

test('authenticated HTML permits same-origin form submissions without relaxing CSRF validation or callback privacy', async () => {
  const html = new Response('<html></html>', {headers: {'Content-Type': 'text/html; charset=utf-8'}});
  assert.equal(http.withAdminHeaders(html, true).headers.get('referrer-policy'), 'same-origin');
  assert.equal(http.withAdminHeaders(new Response('<html>Validation error</html>', {status:400,headers:{'Content-Type':'text/html'}}), true).headers.get('referrer-policy'), 'same-origin');
  assert.equal(http.withAdminHeaders(new Response(null, {status: 303}), true).headers.get('referrer-policy'), 'no-referrer');
  assert.equal(http.withAdminHeaders(new Response('api'), false).headers.get('referrer-policy'), 'no-referrer');
  const {db, sqlite} = database();
  try {
    const active = await session.createAdminSession({db, adminId:'123', sessionSecret:config.sessionSecret, isSecureOrigin:true});
    const cookie = cookiePart(active.setCookieHeader);
    const denied = await http.logoutAdmin(request('/api/admin/auth/logout', {method:'POST', headers:{origin:'null',cookie}}), deps(db));
    assert.equal(denied.status, 403);
    assert.equal(count(sqlite), 1);
    const approved = await http.logoutAdmin(request('/api/admin/auth/logout', {method:'POST', headers:{origin,cookie}}), deps(db));
    assert.equal(approved.status, 303);
    assert.equal(count(sqlite), 0);
  } finally { sqlite.close(); }
});