import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

// Shim `cloudflare:workers` so modules calling it can be loaded in Node tests
// while passing explicit env overrides directly to config helpers.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const env = {};',
      };
    }
    return nextResolve(specifier, context);
  },
});

const cryptoMod = await import('../src/lib/auth/crypto.ts');
const cookiesMod = await import('../src/lib/auth/cookies.ts');
const configMod = await import('../src/lib/auth/config.ts');
const oauthStateMod = await import('../src/lib/auth/oauth-state.ts');
const sessionMod = await import('../src/lib/auth/session.ts');
const githubMod = await import('../src/lib/auth/github.ts');
const cfConfigModule = await import('../cloudflare.config.ts');

const TEST_SESSION_SECRET = '0123456789abcdef0123456789abcdef_secret_key'; // 43 chars
const TEST_OTHER_SECRET = 'fedcba9876543210fedcba9876543210_other_key1'; // 43 chars

function createInMemoryD1() {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = readFileSync(
    resolve(process.cwd(), 'migrations/0001_initial_schema.sql'),
    'utf8'
  );
  sqlite.exec(schemaSql);

  function makePrepared(sql) {
    let boundParams = [];
    const statement = {
      bind(...params) {
        boundParams = params;
        return statement;
      },
      async first() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...boundParams);
        return row ?? null;
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...boundParams);
        return { success: true, results, meta: { changes: 0 } };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...boundParams);
        return {
          success: true,
          meta: {
            changes: Number(info.changes ?? 0),
            last_row_id: Number(info.lastInsertRowid ?? 0),
          },
        };
      },
    };
    return statement;
  }

  return {
    sqlite,
    db: {
      prepare(sql) {
        return makePrepared(sql);
      },
    },
  };
}

test('cloudflare.config: merges .env and .dev.vars with .dev.vars and process.env priority, isolated from prod/preview', async () => {
  const originalCwd = process.cwd();
  const tempDir = mkdtempSync(join(tmpdir(), 'orbyte-cf-cfg-'));
  const savedKeys = [
    'GITHUB_CLIENT_ID',
    'ADMIN_GITHUB_ID',
    'APP_ORIGIN',
    'GITHUB_CLIENT_SECRET',
    'SESSION_SECRET',
  ];
  const prevEnv = Object.fromEntries(savedKeys.map((k) => [k, process.env[k]]));

  try {
    for (const k of savedKeys) {
      delete process.env[k];
    }

    writeFileSync(
      join(tempDir, '.env'),
      [
        'GITHUB_CLIENT_ID=from_dotenv_client',
        'ADMIN_GITHUB_ID=11111111',
        'APP_ORIGIN=http://localhost:9999',
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      join(tempDir, '.dev.vars'),
      [
        'APP_ORIGIN=http://localhost:4321',
        'GITHUB_CLIENT_SECRET=devvars_secret_not_in_text_bindings',
        'SESSION_SECRET=devvars_session_secret_0123456789abcdefghijk',
      ].join('\n'),
      'utf8'
    );

    process.chdir(tempDir);

    const resolveCfConfig = cfConfigModule.default;
    const devCfg = await resolveCfConfig({ mode: 'development', isPreview: false });
    assert.equal(devCfg.worker.env.GITHUB_CLIENT_ID.value, 'from_dotenv_client');
    assert.equal(devCfg.worker.env.ADMIN_GITHUB_ID.value, '11111111');
    assert.equal(devCfg.worker.env.APP_ORIGIN.value, 'http://localhost:4321');
    assert.equal(devCfg.worker.env.GITHUB_CLIENT_SECRET.type, 'secret');
    assert.equal(devCfg.worker.env.SESSION_SECRET.type, 'secret');
    assert.equal('value' in devCfg.worker.env.GITHUB_CLIENT_SECRET, false);
    assert.equal('value' in devCfg.worker.env.SESSION_SECRET, false);

    // process.env overrides merged files
    process.env.GITHUB_CLIENT_ID = 'from_process_env';
    const devWithProcess = await resolveCfConfig({ mode: 'development', isPreview: false });
    assert.equal(devWithProcess.worker.env.GITHUB_CLIENT_ID.value, 'from_process_env');

    delete process.env.GITHUB_CLIENT_ID;

    // Production mode and preview mode must never load local .env / .dev.vars files
    const prodCfg = await resolveCfConfig({ mode: 'production', isPreview: false });
    assert.equal(prodCfg.worker.env.GITHUB_CLIENT_ID.value, '');
    assert.equal(prodCfg.worker.env.ADMIN_GITHUB_ID.value, '');
    assert.equal(prodCfg.worker.env.APP_ORIGIN.value, '');
    assert.equal(prodCfg.worker.env.GITHUB_CLIENT_SECRET.type, 'secret');
    assert.equal(prodCfg.worker.env.SESSION_SECRET.type, 'secret');

    const previewCfg = await resolveCfConfig({ mode: 'development', isPreview: true });
    assert.equal(previewCfg.worker.env.GITHUB_CLIENT_ID.value, '');
    assert.equal(previewCfg.worker.env.ADMIN_GITHUB_ID.value, '');
    assert.equal(previewCfg.worker.env.APP_ORIGIN.value, '');
  } finally {
    process.chdir(originalCwd);
    for (const k of savedKeys) {
      if (prevEnv[k] === undefined) delete process.env[k];
      else process.env[k] = prevEnv[k];
    }
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('crypto: 256-bit random tokens, PKCE S256, domain-separated HMAC, and constant-time compare', async () => {
  const t1 = cryptoMod.randomBytesBase64Url(32);
  const t2 = cryptoMod.randomBytesBase64Url(32);
  assert.equal(t1.length, 43);
  assert.equal(t2.length, 43);
  assert.notEqual(t1, t2);
  assert.match(t1, /^[A-Za-z0-9_-]{43}$/);
  assert.throws(() => cryptoMod.randomBytesBase64Url(8), RangeError);

  const pkce = await cryptoMod.generatePkcePair();
  assert.equal(pkce.codeChallengeMethod, 'S256');
  assert.equal(pkce.codeVerifier.length, 43);
  assert.notEqual(pkce.codeChallenge, pkce.codeVerifier);
  const expectedChallenge = await cryptoMod.sha256Base64Url(pkce.codeVerifier);
  assert.equal(pkce.codeChallenge, expectedChallenge);

  const macState = await cryptoMod.hmacSha256Base64Url(
    TEST_SESSION_SECRET,
    'orbyte-oauth-state-v1',
    'payload-1'
  );
  assert.equal(
    await cryptoMod.verifyHmacSha256Base64Url(
      TEST_SESSION_SECRET,
      'orbyte-oauth-state-v1',
      'payload-1',
      macState
    ),
    true
  );
  // Domain separation: MAC from OAuth state domain must fail under session domain
  assert.equal(
    await cryptoMod.verifyHmacSha256Base64Url(
      TEST_SESSION_SECRET,
      'orbyte-session-v1',
      'payload-1',
      macState
    ),
    false
  );
  assert.equal(
    await cryptoMod.verifyHmacSha256Base64Url(
      TEST_SESSION_SECRET,
      'orbyte-oauth-state-v1',
      'payload-2',
      macState
    ),
    false
  );

  assert.equal(await cryptoMod.constantTimeEqual('123456', '123456'), true);
  assert.equal(await cryptoMod.constantTimeEqual('123456', '123457'), false);
  assert.equal(await cryptoMod.constantTimeEqual('123456', '12345'), false);
});

test('cookies: duplicate names, values containing =, CRLF/invalid chars, and __Host-/__Secure- prefix rules', () => {
  // Duplicate cookie names keep first occurrence; values containing `=` stay intact
  const parsed = cookiesMod.parseCookieHeader(
    'orbyte_session=first_val=part; other=a=b=c; orbyte_session=shadowed; empty='
  );
  assert.equal(parsed.get('orbyte_session'), 'first_val=part');
  assert.equal(parsed.get('other'), 'a=b=c');
  assert.equal(parsed.get('empty'), '');

  // Reject invalid characters and CRLF injection in cookie name or value
  for (const badName of ['bad name', 'bad;name', 'bad\r\nname', '']) {
    assert.throws(() =>
      cookiesMod.serializeCookie({
        name: badName,
        value: 'valid',
        path: '/',
        maxAgeSeconds: 60,
      })
    );
  }
  for (const badValue of ['val;evil=1', 'val\r\nX-Injected: 1', 'val with space']) {
    assert.throws(() =>
      cookiesMod.serializeCookie({
        name: 'orbyte_session',
        value: badValue,
        path: '/',
        maxAgeSeconds: 60,
      })
    );
  }

  // Enforce __Host- and __Secure- prefix rules
  assert.throws(() =>
    cookiesMod.serializeCookie({
      name: '__Host-orbyte_session',
      value: 'abc',
      path: '/',
      maxAgeSeconds: 60,
      secure: false,
    })
  );
  assert.throws(() =>
    cookiesMod.serializeCookie({
      name: '__Host-orbyte_session',
      value: 'abc',
      path: '/admin',
      maxAgeSeconds: 60,
      secure: true,
    })
  );
  assert.throws(() =>
    cookiesMod.serializeCookie({
      name: '__Secure-orbyte_oauth',
      value: 'abc',
      path: '/api/admin/auth/callback',
      maxAgeSeconds: 60,
      secure: false,
    })
  );
});

test('config: SESSION_SECRET strict rules, IPv6/origin checks, same-origin Referer, and rate-limit fallback', async () => {
  const validEnv = {
    GITHUB_CLIENT_ID: 'Iv1.testclientid',
    GITHUB_CLIENT_SECRET: 'super_secret_github_client_secret',
    ADMIN_GITHUB_ID: '987654321',
    APP_ORIGIN: 'http://localhost:4321',
    SESSION_SECRET: TEST_SESSION_SECRET,
  };

  const localCfg = configMod.getAuthConfig(validEnv);
  assert.equal(localCfg.isSecureOrigin, false);
  assert.equal(
    localCfg.githubCallbackUrl,
    'http://localhost:4321/api/admin/auth/callback'
  );

  // Valid 64-char hex secret and 43-char random Base64URL secret
  const hexSecret = '0123456789abcdef'.repeat(4); // 64 chars
  assert.equal(
    configMod.getAuthConfig({ ...validEnv, SESSION_SECRET: hexSecret }).sessionSecret,
    hexSecret
  );
  const b64Secret = cryptoMod.randomBytesBase64Url(32); // 43 chars
  assert.equal(
    configMod.getAuthConfig({ ...validEnv, SESSION_SECRET: b64Secret }).sessionSecret,
    b64Secret
  );

  // Reject short secrets, leading/trailing whitespace, internal spaces, and disallowed characters
  for (const badSecret of [
    '',
    'too-short',
    'a'.repeat(42),
    ` ${TEST_SESSION_SECRET}`,
    `${TEST_SESSION_SECRET} `,
    `${TEST_SESSION_SECRET}\n`,
    `${TEST_SESSION_SECRET.slice(0, 20)} ${TEST_SESSION_SECRET.slice(21)}`,
    `${TEST_SESSION_SECRET.slice(0, 42)}=`,
    `${TEST_SESSION_SECRET.slice(0, 42)}+`,
  ]) {
    assert.throws(
      () => configMod.getAuthConfig({ ...validEnv, SESSION_SECRET: badSecret }),
      configMod.AuthConfigError
    );
  }

  // IPv6 loopback allowed for local HTTP; non-loopback or subdomain-spoofed localhost rejected
  const ipv6Cfg = configMod.getAuthConfig({
    ...validEnv,
    APP_ORIGIN: 'http://[::1]:4321',
  });
  assert.equal(ipv6Cfg.isSecureOrigin, false);
  assert.equal(ipv6Cfg.appOrigin, 'http://[::1]:4321');

  const prodCfg = configMod.getAuthConfig({
    ...validEnv,
    APP_ORIGIN: 'https://orbyte.example',
  });
  assert.equal(prodCfg.isSecureOrigin, true);
  assert.equal(
    prodCfg.githubCallbackUrl,
    'https://orbyte.example/api/admin/auth/callback'
  );

  // Never trust usernames or malformed IDs
  for (const badId of ['sample_username', '0', '-12', '00123', '123abc', '']) {
    assert.equal(configMod.parsePositiveNumericId(badId), null);
    assert.throws(
      () => configMod.getAuthConfig({ ...validEnv, ADMIN_GITHUB_ID: badId }),
      configMod.AuthConfigError
    );
  }

  // Never allow insecure non-loopback HTTP, paths, wildcards, queries, or credentials in APP_ORIGIN
  for (const badOrigin of [
    '',
    'http://orbyte.example',
    'http://app.localhost:4321',
    'http://192.168.1.10:4321',
    'https://*.orbyte.example',
    'https://orbyte.example/admin',
    'https://orbyte.example?x=1',
    'https://user:pass@orbyte.example',
    'javascript:alert(1)',
  ]) {
    assert.throws(
      () => configMod.validateAppOrigin(badOrigin),
      configMod.AuthConfigError
    );
  }

  // Same-origin CSRF helper: Origin, Sec-Fetch-Site + Referer, and spoofed Referer rejections
  assert.equal(
    configMod.isTrustedSameOriginRequest(
      new Request('https://orbyte.example/api/admin/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://orbyte.example' },
      }),
      'https://orbyte.example'
    ),
    true
  );
  assert.equal(
    configMod.isTrustedSameOriginRequest(
      new Request('https://orbyte.example/api/admin/auth/logout', {
        method: 'POST',
        headers: {
          'Sec-Fetch-Site': 'same-origin',
          Referer: 'https://orbyte.example/admin',
        },
      }),
      'https://orbyte.example'
    ),
    true
  );
  for (const badHeaders of [
    { Origin: 'https://evil.example' },
    { Origin: 'null' },
    { 'Sec-Fetch-Site': 'cross-site', Referer: 'https://orbyte.example/admin' },
    { 'Sec-Fetch-Site': 'same-origin', Referer: 'https://orbyte.example.evil.com/admin' },
    { 'Sec-Fetch-Site': 'same-origin' },
    {},
  ]) {
    assert.equal(
      configMod.isTrustedSameOriginRequest(
        new Request('https://orbyte.example/api/admin/auth/logout', {
          method: 'POST',
          headers: badHeaders,
        }),
        'https://orbyte.example'
      ),
      false
    );
  }

  // Rate limiter binding integration, missing IP fallback, and error fallback
  let seenKey = '';
  const fakeLimiter = {
    async limit({ key }) {
      seenKey = key;
      return { success: false };
    },
  };
  const limitRes = await configMod.checkAuthRateLimit(
    new Request('https://orbyte.example/api/admin/auth/login', {
      headers: { 'cf-connecting-ip': '203.0.113.42' },
    }),
    fakeLimiter
  );
  assert.equal(seenKey, 'auth:203.0.113.42');
  assert.deepEqual(limitRes, { allowed: false, unavailable: false });

  await configMod.checkAuthRateLimit(
    new Request('http://localhost:4321/api/admin/auth/login'),
    {
      async limit({ key }) {
        seenKey = key;
        return { success: true };
      },
    }
  );
  assert.equal(seenKey, 'auth:local-loopback');

  const failingLimiterRes = await configMod.checkAuthRateLimit(
    new Request('https://orbyte.example/api/admin/auth/login'),
    {
      async limit() {
        throw new Error('rate limit backend temporarily unreachable');
      },
    }
  );
  assert.deepEqual(failingLimiterRes, { allowed: true, unavailable: true });
});

test('oauth-state: signed cookie, PKCE, expiry, future skew, tamper, oversized, traversal/backslash redirect, and clear cookie', async () => {
  const nowMs = 1_700_000_000_000;
  const tx = await oauthStateMod.createOAuthTransaction({
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: true,
    nextPath: '/admin/articles',
    nowMs,
  });

  assert.match(tx.setCookieHeader, /^__Secure-orbyte_oauth=/);
  assert.ok(tx.setCookieHeader.includes('Path=/api/admin/auth/callback'));
  assert.ok(tx.setCookieHeader.includes('HttpOnly'));
  assert.ok(tx.setCookieHeader.includes('Secure'));
  assert.ok(tx.setCookieHeader.includes('SameSite=Lax'));
  assert.ok(tx.setCookieHeader.includes('Max-Age=300'));
  assert.equal(tx.codeChallengeMethod, 'S256');
  assert.equal(tx.nextPath, '/admin/articles');

  const cookiePair = tx.setCookieHeader.split(';')[0];

  // Valid round-trip
  const verified = await oauthStateMod.verifyOAuthStateCookie({
    cookieHeader: cookiePair,
    queryState: tx.state,
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: true,
    nowMs: nowMs + 60_000,
  });
  assert.deepEqual(verified, {
    valid: true,
    codeVerifier: tx.codeVerifier,
    nextPath: '/admin/articles',
  });

  // Missing / short / oversized queryState
  for (const badState of [null, '', 'short', 'x'.repeat(257)]) {
    const res = await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: cookiePair,
      queryState: badState,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs,
    });
    assert.deepEqual(res, { valid: false, reason: 'missing_state' });
  }

  // Missing cookie
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: '',
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs,
    }),
    { valid: false, reason: 'missing_cookie' }
  );

  // Oversized & malformed cookies
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: `__Secure-orbyte_oauth=${'a'.repeat(2050)}.sig`,
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs,
    }),
    { valid: false, reason: 'malformed' }
  );
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: '__Secure-orbyte_oauth=nodothere',
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs,
    }),
    { valid: false, reason: 'malformed' }
  );
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: '__Secure-orbyte_oauth=a.b.c',
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs,
    }),
    { valid: false, reason: 'malformed' }
  );

  // Signed malformed payload (valid HMAC over non-JSON or bad payload schema)
  const badPayloadEncoded = cryptoMod.base64UrlEncode(cryptoMod.utf8Encode('{"v":99}'));
  const badPayloadSig = await cryptoMod.hmacSha256Base64Url(
    TEST_SESSION_SECRET,
    oauthStateMod.OAUTH_STATE_DOMAIN,
    badPayloadEncoded
  );
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: `__Secure-orbyte_oauth=${badPayloadEncoded}.${badPayloadSig}`,
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs,
    }),
    { valid: false, reason: 'malformed' }
  );

  // State mismatch
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: cookiePair,
      queryState: cryptoMod.randomBytesBase64Url(32),
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs: nowMs + 1000,
    }),
    { valid: false, reason: 'state_mismatch' }
  );

  // Expired
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: cookiePair,
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs: nowMs + 301_000,
    }),
    { valid: false, reason: 'expired' }
  );

  // Future-issued timestamp beyond allowed 5s clock skew
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: cookiePair,
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs: nowMs - 10_000,
    }),
    { valid: false, reason: 'expired' }
  );

  // Tampered payload
  const [payloadPart, sigPart] = cookiePair.split('=')[1].split('.');
  const tamperedCookie = `__Secure-orbyte_oauth=${payloadPart.slice(0, -1)}A.${sigPart}`;
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: tamperedCookie,
      queryState: tx.state,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      nowMs: nowMs + 1000,
    }),
    { valid: false, reason: 'bad_signature' }
  );

  // Wrong secret
  assert.deepEqual(
    await oauthStateMod.verifyOAuthStateCookie({
      cookieHeader: cookiePair,
      queryState: tx.state,
      sessionSecret: TEST_OTHER_SECRET,
      isSecureOrigin: true,
      nowMs: nowMs + 1000,
    }),
    { valid: false, reason: 'bad_signature' }
  );

  // Open-redirect, encoded traversal, and backslash sanitization
  for (const dangerousRedirect of [
    '//evil.com',
    '/',
    'https://evil.example/admin',
    '/admin/../etc',
    '/admin/%2e%2e/secret',
    '/admin/%2E%2E/secret',
    '/admin\\evil',
    '/admin/foo\\..\\bar',
    '/admin@evil.example',
  ]) {
    assert.equal(oauthStateMod.sanitizeAdminRedirectPath(dangerousRedirect), '/admin');
  }
  assert.equal(oauthStateMod.sanitizeAdminRedirectPath('/admin/drafts?page=2'), '/admin/drafts?page=2');

  // Clear-cookie attributes for both HTTPS and local HTTP
  const clearHttps = oauthStateMod.buildClearOAuthStateCookie(true);
  assert.match(clearHttps, /^__Secure-orbyte_oauth=;/);
  assert.ok(clearHttps.includes('Max-Age=0'));
  assert.ok(clearHttps.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
  assert.ok(clearHttps.includes('Path=/api/admin/auth/callback'));
  assert.ok(clearHttps.includes('HttpOnly'));
  assert.ok(clearHttps.includes('Secure'));
  assert.ok(clearHttps.includes('SameSite=Lax'));

  const clearHttp = oauthStateMod.buildClearOAuthStateCookie(false);
  assert.match(clearHttp, /^orbyte_oauth=;/);
  assert.equal(clearHttp.includes('; Secure'), false);
});

test('session: hashed storage, malformed tokens, boundary expiry, admin ID checks, multi-session isolation, and corrupt DB rows', async () => {
  const { sqlite, db } = createInMemoryD1();
  const nowMs = 1_700_000_000_000;

  try {
    // Invalid admin IDs rejected on create & validate
    for (const badAdminId of ['0', '-5', 'sample_username', '']) {
      await assert.rejects(() =>
        sessionMod.createAdminSession({
          db,
          adminId: badAdminId,
          sessionSecret: TEST_SESSION_SECRET,
          isSecureOrigin: true,
          nowMs,
        })
      );
      await assert.rejects(() =>
        sessionMod.validateAdminSession({
          db,
          cookieHeader: '',
          sessionSecret: TEST_SESSION_SECRET,
          expectedAdminId: badAdminId,
          isSecureOrigin: true,
          nowMs,
        })
      );
    }

    // Create two independent sessions (A and B)
    const sessionA = await sessionMod.createAdminSession({
      db,
      adminId: '987654321',
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      userAgent: 'Mozilla/5.0\r\nInjected: bad',
      nowMs,
      ttlSeconds: 3600,
    });
    const sessionB = await sessionMod.createAdminSession({
      db,
      adminId: '987654321',
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      userAgent: 'SecondBrowser/1.0',
      nowMs,
      ttlSeconds: 3600,
    });

    assert.match(sessionA.setCookieHeader, /^__Host-orbyte_session=/);
    assert.ok(sessionA.setCookieHeader.includes('Path=/'));
    assert.ok(sessionA.setCookieHeader.includes('HttpOnly'));
    assert.ok(sessionA.setCookieHeader.includes('Secure'));
    assert.ok(sessionA.setCookieHeader.includes('SameSite=Lax'));
    assert.ok(!sessionA.setCookieHeader.includes('Domain='));

    const rows = sqlite
      .prepare('SELECT id, admin_id, expires_at, user_agent FROM admin_sessions ORDER BY rowid ASC')
      .all();
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].id, sessionA.rawToken);
    assert.match(String(rows[0].id), /^[0-9a-f]{64}$/);
    assert.equal(rows[0].user_agent, 'Mozilla/5.0Injected: bad');

    const cookieA = sessionA.setCookieHeader.split(';')[0];
    const cookieB = sessionB.setCookieHeader.split(';')[0];

    // Malformed & missing session tokens
    const missing = await sessionMod.validateAdminSession({
      db,
      cookieHeader: '',
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs,
    });
    assert.deepEqual(missing, {
      authenticated: false,
      reason: 'missing_cookie',
      shouldClearCookie: false,
    });

    for (const badToken of ['short', 'invalid!chars'.repeat(5), 'a'.repeat(129)]) {
      const malformed = await sessionMod.validateAdminSession({
        db,
        cookieHeader: `__Host-orbyte_session=${badToken}`,
        sessionSecret: TEST_SESSION_SECRET,
        expectedAdminId: '987654321',
        isSecureOrigin: true,
        nowMs,
      });
      assert.equal(malformed.authenticated, false);
      if (!malformed.authenticated) {
        assert.equal(malformed.reason, 'malformed_token');
        assert.equal(malformed.shouldClearCookie, true);
      }
    }

    // Exact expiration boundary: expiresAtMs - 1 valid; exact expiresAtMs rejected
    const expiresAtMs = Date.parse(sessionA.expiresAt);
    const justBeforeExpiry = await sessionMod.validateAdminSession({
      db,
      cookieHeader: cookieA,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs: expiresAtMs - 1,
    });
    assert.equal(justBeforeExpiry.authenticated, true);

    const exactExpiry = await sessionMod.validateAdminSession({
      db,
      cookieHeader: cookieA,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs: expiresAtMs,
    });
    assert.equal(exactExpiry.authenticated, false);
    if (!exactExpiry.authenticated) {
      assert.equal(exactExpiry.reason, 'not_found_or_expired');
    }

    // Older sessions must also obey the new one-hour absolute ceiling.
    assert.equal(sessionMod.SESSION_TTL_SECONDS, 3600);
    sqlite.prepare('UPDATE admin_sessions SET expires_at=? WHERE id=?').run(new Date(nowMs + 12*3600000).toISOString(), rows[0].id);
    const legacyValid = await sessionMod.validateAdminSession({db,cookieHeader:cookieA,sessionSecret:TEST_SESSION_SECRET,expectedAdminId:'987654321',isSecureOrigin:true,nowMs:nowMs+3599999});
    assert.equal(legacyValid.authenticated,true);
    assert.equal(legacyValid.session.expiresAt,new Date(nowMs+3600000).toISOString());
    const legacyExpired = await sessionMod.validateAdminSession({db,cookieHeader:cookieA,sessionSecret:TEST_SESSION_SECRET,expectedAdminId:'987654321',isSecureOrigin:true,nowMs:nowMs+3600000});
    assert.equal(legacyExpired.authenticated,false);
    sqlite.prepare('UPDATE admin_sessions SET expires_at=? WHERE id=?').run(sessionA.expiresAt,rows[0].id);
    // Multiple-session isolation: revoking Session B leaves Session A valid
    const revokedB = await sessionMod.revokeAdminSession({
      db,
      cookieHeader: cookieB,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
    });
    assert.ok(revokedB.clearCookieHeader.includes('Max-Age=0'));

    const postRevokeB = await sessionMod.validateAdminSession({
      db,
      cookieHeader: cookieB,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs: nowMs + 1000,
    });
    assert.equal(postRevokeB.authenticated, false);

    const stillValidA = await sessionMod.validateAdminSession({
      db,
      cookieHeader: cookieA,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs: nowMs + 1000,
    });
    assert.equal(stillValidA.authenticated, true);

    // Wrong expected admin ID rejects valid session
    const mismatch = await sessionMod.validateAdminSession({
      db,
      cookieHeader: cookieA,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '111111111',
      isSecureOrigin: true,
      nowMs: nowMs + 1000,
    });
    assert.equal(mismatch.authenticated, false);
    if (!mismatch.authenticated) {
      assert.equal(mismatch.reason, 'admin_mismatch');
    }

    // Corrupt non-ISO `expires_at` row in D1 is still rejected by Date.parse guard
    const corruptRaw = cryptoMod.randomBytesBase64Url(32);
    const corruptHash = await sessionMod.hashSessionToken(corruptRaw, TEST_SESSION_SECRET);
    sqlite
      .prepare('INSERT INTO admin_sessions (id, admin_id, expires_at) VALUES (?, ?, ?)')
      .run(corruptHash, '987654321', 'z-not-a-valid-date');
    const corruptRes = await sessionMod.validateAdminSession({
      db,
      cookieHeader: `__Host-orbyte_session=${corruptRaw}`,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs,
    });
    assert.equal(corruptRes.authenticated, false);
    if (!corruptRes.authenticated) {
      assert.equal(corruptRes.reason, 'not_found_or_expired');
    }
  } finally {
    sqlite.close();
  }
});

test('github: PKCE S256, minimal scope, HTTP/JSON/ID/timeout error safety, and credential non-leakage', async () => {
  const authUrl = new URL(
    githubMod.buildGitHubAuthorizeUrl({
      clientId: 'Iv1.localclient',
      redirectUri: 'http://localhost:4321/api/admin/auth/callback',
      state: 'state_token_example_value_32_characters',
      codeChallenge: 'challenge_value_example',
    })
  );
  assert.equal(authUrl.origin + authUrl.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(authUrl.searchParams.get('client_id'), 'Iv1.localclient');
  assert.equal(
    authUrl.searchParams.get('redirect_uri'),
    'http://localhost:4321/api/admin/auth/callback'
  );
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.has('scope'), false);

  const cfg = configMod.getAuthConfig({
    GITHUB_CLIENT_ID: 'Iv1.localclient',
    GITHUB_CLIENT_SECRET: 'SUPER_SECRET_CLIENT_VALUE',
    ADMIN_GITHUB_ID: '987654321',
    APP_ORIGIN: 'http://localhost:4321',
    SESSION_SECRET: TEST_SESSION_SECRET,
  });

  const sensitiveCode = 'SENSITIVE_AUTH_CODE';
  const sensitiveVerifier = 'SENSITIVE_PKCE_VERIFIER_12345678901234567890';
  const sensitiveAccessToken = 'gho_SENSITIVE_ACCESS_TOKEN';

  function assertNoSecretsLeaked(err) {
    assert.ok(err instanceof githubMod.GitHubAuthError);
    assert.equal(err.message.includes('SUPER_SECRET_CLIENT_VALUE'), false);
    assert.equal(err.message.includes(sensitiveCode), false);
    assert.equal(err.message.includes(sensitiveVerifier), false);
    assert.equal(err.message.includes(sensitiveAccessToken), false);
    return true;
  }

  // 1. Authorized flow verifies signal timeout & returns zero access_token
  const okOutcome = await githubMod.verifyGitHubAdminOAuthCallback({
    config: cfg,
    code: sensitiveCode,
    codeVerifier: sensitiveVerifier,
    async fetchFn(url, init) {
      assert.ok(init?.signal instanceof AbortSignal);
      if (url === githubMod.GITHUB_TOKEN_URL) {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.code_verifier, sensitiveVerifier);
        assert.equal(body.redirect_uri, 'http://localhost:4321/api/admin/auth/callback');
        return new Response(
          JSON.stringify({ access_token: sensitiveAccessToken, token_type: 'bearer' }),
          { status: 200 }
        );
      }
      assert.equal(url, githubMod.GITHUB_USER_URL);
      return new Response(JSON.stringify({ id: 987654321, login: 'sample_admin' }), {
        status: 200,
      });
    },
  });
  assert.deepEqual(okOutcome, {
    authorized: true,
    adminId: '987654321',
    login: 'sample_admin',
  });
  assert.equal('accessToken' in okOutcome, false);

  // 2. Different numeric ID even with matching username/login MUST fail
  const spoofedLoginOutcome = await githubMod.verifyGitHubAdminOAuthCallback({
    config: cfg,
    code: sensitiveCode,
    codeVerifier: sensitiveVerifier,
    async fetchFn(url) {
      if (url === githubMod.GITHUB_TOKEN_URL) {
        return new Response(
          JSON.stringify({ access_token: sensitiveAccessToken, token_type: 'bearer' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: 111111111, login: 'sample_admin' }), {
        status: 200,
      });
    },
  });
  assert.deepEqual(spoofedLoginOutcome, {
    authorized: false,
    reason: 'forbidden_identity',
  });

  // 3. Invalid token types / HTTP 200 OAuth error / HTTP 401 & 500 / malformed JSON
  for (const tokenPayload of [
    JSON.stringify({ error: 'bad_verification_code', error_description: 'bad code' }),
    JSON.stringify({ access_token: sensitiveAccessToken, token_type: 'mac' }),
    JSON.stringify({ access_token: '', token_type: 'bearer' }),
    '{not-json',
  ]) {
    await assert.rejects(
      () =>
        githubMod.exchangeGitHubCodeForToken({
          clientId: cfg.githubClientId,
          clientSecret: cfg.githubClientSecret,
          code: sensitiveCode,
          redirectUri: cfg.githubCallbackUrl,
          codeVerifier: sensitiveVerifier,
          fetchFn: async () => new Response(tokenPayload, { status: 200 }),
        }),
      assertNoSecretsLeaked
    );
  }

  for (const status of [401, 500]) {
    await assert.rejects(
      () =>
        githubMod.exchangeGitHubCodeForToken({
          clientId: cfg.githubClientId,
          clientSecret: cfg.githubClientSecret,
          code: sensitiveCode,
          redirectUri: cfg.githubCallbackUrl,
          codeVerifier: sensitiveVerifier,
          fetchFn: async () => new Response('fail', { status }),
        }),
      (err) => assertNoSecretsLeaked(err) && err.code === 'TOKEN_EXCHANGE_FAILED'
    );
    await assert.rejects(
      () =>
        githubMod.fetchGitHubUser(sensitiveAccessToken, async () =>
          new Response('fail', { status })
        ),
      (err) => assertNoSecretsLeaked(err) && err.code === 'USER_FETCH_FAILED'
    );
  }

  // 4. Invalid GitHub user JSON & invalid user IDs
  for (const badUserBody of [
    'not-json',
    '[]',
    JSON.stringify({ id: '987654321' }),
    JSON.stringify({ id: 0 }),
    JSON.stringify({ id: -42 }),
    JSON.stringify({ id: 12.5 }),
    JSON.stringify({ id: null }),
  ]) {
    await assert.rejects(
      () =>
        githubMod.fetchGitHubUser(sensitiveAccessToken, async () =>
          new Response(badUserBody, { status: 200 })
        ),
      assertNoSecretsLeaked
    );
  }

  // 5. Timeout and network errors never leak secrets/tokens
  await assert.rejects(
    () =>
      githubMod.exchangeGitHubCodeForToken({
        clientId: cfg.githubClientId,
        clientSecret: cfg.githubClientSecret,
        code: sensitiveCode,
        redirectUri: cfg.githubCallbackUrl,
        codeVerifier: sensitiveVerifier,
        fetchFn: async () => {
          const timeoutErr = new Error(
            `Timeout calling ${cfg.githubClientSecret} with ${sensitiveVerifier}`
          );
          timeoutErr.name = 'TimeoutError';
          throw timeoutErr;
        },
      }),
    (err) => assertNoSecretsLeaked(err) && err.code === 'GITHUB_TIMEOUT'
  );

  await assert.rejects(
    () =>
      githubMod.fetchGitHubUser(sensitiveAccessToken, async () => {
        throw new Error(`Socket reset sending Bearer ${sensitiveAccessToken}`);
      }),
    (err) => assertNoSecretsLeaked(err) && err.code === 'GITHUB_NETWORK_ERROR'
  );
});
