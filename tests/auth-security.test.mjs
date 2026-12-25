import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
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
const configMod = await import('../src/lib/auth/config.ts');
const oauthStateMod = await import('../src/lib/auth/oauth-state.ts');
const sessionMod = await import('../src/lib/auth/session.ts');
const githubMod = await import('../src/lib/auth/github.ts');

const TEST_SESSION_SECRET = '0123456789abcdef0123456789abcdef_secret_key';
const TEST_OTHER_SECRET = 'fedcba9876543210fedcba9876543210_other_key';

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
    'dtn-oauth-state-v1',
    'payload-1'
  );
  assert.equal(
    await cryptoMod.verifyHmacSha256Base64Url(
      TEST_SESSION_SECRET,
      'dtn-oauth-state-v1',
      'payload-1',
      macState
    ),
    true
  );
  // Domain separation: MAC from OAuth state domain must fail under session domain
  assert.equal(
    await cryptoMod.verifyHmacSha256Base64Url(
      TEST_SESSION_SECRET,
      'dtn-session-v1',
      'payload-1',
      macState
    ),
    false
  );
  assert.equal(
    await cryptoMod.verifyHmacSha256Base64Url(
      TEST_SESSION_SECRET,
      'dtn-oauth-state-v1',
      'payload-2',
      macState
    ),
    false
  );

  assert.equal(await cryptoMod.constantTimeEqual('123456', '123456'), true);
  assert.equal(await cryptoMod.constantTimeEqual('123456', '123457'), false);
  assert.equal(await cryptoMod.constantTimeEqual('123456', '12345'), false);
});

test('config: strict numeric GitHub ID, trusted APP_ORIGIN, same-origin CSRF, and rate limiting', async () => {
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

  const prodCfg = configMod.getAuthConfig({
    ...validEnv,
    APP_ORIGIN: 'https://dastechnotes.example',
  });
  assert.equal(prodCfg.isSecureOrigin, true);
  assert.equal(
    prodCfg.githubCallbackUrl,
    'https://dastechnotes.example/api/admin/auth/callback'
  );

  // Never trust usernames or malformed IDs
  for (const badId of ['CoderDebajyoti', '0', '-12', '00123', '123abc', '']) {
    assert.equal(configMod.parsePositiveNumericId(badId), null);
    assert.throws(
      () => configMod.getAuthConfig({ ...validEnv, ADMIN_GITHUB_ID: badId }),
      configMod.AuthConfigError
    );
  }

  // Never allow insecure non-loopback HTTP, paths, or credentials in APP_ORIGIN
  for (const badOrigin of [
    '',
    'http://dastechnotes.example',
    'https://dastechnotes.example/admin',
    'https://user:pass@dastechnotes.example',
    'javascript:alert(1)',
  ]) {
    assert.throws(
      () => configMod.validateAppOrigin(badOrigin),
      configMod.AuthConfigError
    );
  }

  assert.throws(
    () => configMod.getAuthConfig({ ...validEnv, SESSION_SECRET: 'too-short' }),
    configMod.AuthConfigError
  );

  // Same-origin CSRF helper
  assert.equal(
    configMod.isTrustedSameOriginRequest(
      new Request('http://localhost:4321/api/admin/auth/logout', {
        method: 'POST',
        headers: { Origin: 'http://localhost:4321' },
      }),
      'http://localhost:4321'
    ),
    true
  );
  assert.equal(
    configMod.isTrustedSameOriginRequest(
      new Request('http://localhost:4321/api/admin/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      }),
      'http://localhost:4321'
    ),
    false
  );
  assert.equal(
    configMod.isTrustedSameOriginRequest(
      new Request('http://localhost:4321/api/admin/auth/logout', {
        method: 'POST',
      }),
      'http://localhost:4321'
    ),
    false
  );

  // Rate limiter binding integration
  let seenKey = '';
  const fakeLimiter = {
    async limit({ key }) {
      seenKey = key;
      return { success: false };
    },
  };
  const limitRes = await configMod.checkAuthRateLimit(
    new Request('https://dastechnotes.example/api/admin/auth/login', {
      headers: { 'cf-connecting-ip': '203.0.113.42' },
    }),
    fakeLimiter
  );
  assert.equal(seenKey, 'auth:203.0.113.42');
  assert.deepEqual(limitRes, { allowed: false, unavailable: false });
});

test('oauth-state: signed HttpOnly cookie, PKCE challenge, expiry, tamper resistance, and open-redirect sanitization', async () => {
  const nowMs = 1_700_000_000_000;
  const tx = await oauthStateMod.createOAuthTransaction({
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: true,
    nextPath: '/admin/articles',
    nowMs,
  });

  assert.match(tx.setCookieHeader, /^__Secure-dtn_oauth=/);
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

  // State mismatch
  const mismatch = await oauthStateMod.verifyOAuthStateCookie({
    cookieHeader: cookiePair,
    queryState: cryptoMod.randomBytesBase64Url(32),
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: true,
    nowMs: nowMs + 1000,
  });
  assert.deepEqual(mismatch, { valid: false, reason: 'state_mismatch' });

  // Expired
  const expired = await oauthStateMod.verifyOAuthStateCookie({
    cookieHeader: cookiePair,
    queryState: tx.state,
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: true,
    nowMs: nowMs + 301_000,
  });
  assert.deepEqual(expired, { valid: false, reason: 'expired' });

  // Tampered payload
  const [payloadPart, sigPart] = cookiePair.split('=')[1].split('.');
  const tamperedCookie = `__Secure-dtn_oauth=${payloadPart.slice(0, -1)}A.${sigPart}`;
  const tampered = await oauthStateMod.verifyOAuthStateCookie({
    cookieHeader: tamperedCookie,
    queryState: tx.state,
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: true,
    nowMs: nowMs + 1000,
  });
  assert.deepEqual(tampered, { valid: false, reason: 'bad_signature' });

  // Wrong secret
  const wrongSecret = await oauthStateMod.verifyOAuthStateCookie({
    cookieHeader: cookiePair,
    queryState: tx.state,
    sessionSecret: TEST_OTHER_SECRET,
    isSecureOrigin: true,
    nowMs: nowMs + 1000,
  });
  assert.deepEqual(wrongSecret, { valid: false, reason: 'bad_signature' });

  // Open-redirect sanitization
  assert.equal(oauthStateMod.sanitizeAdminRedirectPath('//evil.com'), '/admin');
  assert.equal(oauthStateMod.sanitizeAdminRedirectPath('/'), '/admin');
  assert.equal(oauthStateMod.sanitizeAdminRedirectPath('/admin/../etc'), '/admin');
  assert.equal(oauthStateMod.sanitizeAdminRedirectPath('/admin/drafts'), '/admin/drafts');

  // Local HTTP uses non-__Secure prefix without Secure
  const localTx = await oauthStateMod.createOAuthTransaction({
    sessionSecret: TEST_SESSION_SECRET,
    isSecureOrigin: false,
    nowMs,
  });
  assert.match(localTx.setCookieHeader, /^dtn_oauth=/);
  assert.equal(localTx.setCookieHeader.includes('; Secure'), false);
});

test('session: hashed storage in SQLite D1, cookie flags, validation, mismatch rejection, expiration purge, and logout', async () => {
  const { sqlite, db } = createInMemoryD1();
  const nowMs = 1_700_000_000_000;

  try {
    const created = await sessionMod.createAdminSession({
      db,
      adminId: '987654321',
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: true,
      userAgent: 'Mozilla/5.0\r\nInjected: bad',
      nowMs,
      ttlSeconds: 3600,
    });

    assert.match(created.setCookieHeader, /^__Host-dtn_session=/);
    assert.ok(created.setCookieHeader.includes('Path=/'));
    assert.ok(created.setCookieHeader.includes('HttpOnly'));
    assert.ok(created.setCookieHeader.includes('Secure'));
    assert.ok(created.setCookieHeader.includes('SameSite=Lax'));
    assert.ok(!created.setCookieHeader.includes('Domain='));

    const rows = sqlite
      .prepare('SELECT id, admin_id, expires_at, user_agent FROM admin_sessions')
      .all();
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].id, created.rawToken);
    assert.match(String(rows[0].id), /^[0-9a-f]{64}$/);
    assert.equal(rows[0].admin_id, '987654321');
    assert.equal(rows[0].user_agent, 'Mozilla/5.0Injected: bad');

    const cookieHeader = created.setCookieHeader.split(';')[0];

    // Valid validation
    const valid = await sessionMod.validateAdminSession({
      db,
      cookieHeader,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs: nowMs + 10_000,
    });
    assert.equal(valid.authenticated, true);
    if (valid.authenticated) {
      assert.equal(valid.session.adminId, '987654321');
    }

    // Wrong expected admin ID rejects even valid session row
    const mismatch = await sessionMod.validateAdminSession({
      db,
      cookieHeader,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '111111111',
      isSecureOrigin: true,
      nowMs: nowMs + 10_000,
    });
    assert.equal(mismatch.authenticated, false);
    if (!mismatch.authenticated) {
      assert.equal(mismatch.reason, 'admin_mismatch');
      assert.equal(mismatch.shouldClearCookie, true);
    }

    // Expired session rejected & cleaned up on next login
    const expired = await sessionMod.validateAdminSession({
      db,
      cookieHeader,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: true,
      nowMs: nowMs + 3_700_000,
    });
    assert.equal(expired.authenticated, false);
    if (!expired.authenticated) {
      assert.equal(expired.reason, 'not_found_or_expired');
    }

    // Creating new session after expiry purges expired row first
    const second = await sessionMod.createAdminSession({
      db,
      adminId: '987654321',
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: false,
      nowMs: nowMs + 3_700_000,
      ttlSeconds: 3600,
    });
    assert.match(second.setCookieHeader, /^dtn_session=/);
    assert.equal(second.setCookieHeader.includes('; Secure'), false);
    const afterPurgeCount = sqlite
      .prepare('SELECT COUNT(*) AS count FROM admin_sessions')
      .get();
    assert.equal(afterPurgeCount.count, 1);

    // Revocation / logout deletes row and invalidates token
    const secondCookie = second.setCookieHeader.split(';')[0];
    const revoked = await sessionMod.revokeAdminSession({
      db,
      cookieHeader: secondCookie,
      sessionSecret: TEST_SESSION_SECRET,
      isSecureOrigin: false,
    });
    assert.ok(revoked.clearCookieHeader.includes('Max-Age=0'));
    const countAfterLogout = sqlite
      .prepare('SELECT COUNT(*) AS count FROM admin_sessions')
      .get();
    assert.equal(countAfterLogout.count, 0);

    const postLogoutValidation = await sessionMod.validateAdminSession({
      db,
      cookieHeader: secondCookie,
      sessionSecret: TEST_SESSION_SECRET,
      expectedAdminId: '987654321',
      isSecureOrigin: false,
      nowMs: nowMs + 3_701_000,
    });
    assert.equal(postLogoutValidation.authenticated, false);
  } finally {
    sqlite.close();
  }
});

test('github: PKCE S256 authorize URL omits unnecessary scopes, verifies numeric ID, and never exposes access token', async () => {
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
    GITHUB_CLIENT_SECRET: 'local_secret_value',
    ADMIN_GITHUB_ID: '987654321',
    APP_ORIGIN: 'http://localhost:4321',
    SESSION_SECRET: TEST_SESSION_SECRET,
  });

  // 1. Authorized admin user
  const okOutcome = await githubMod.verifyGitHubAdminOAuthCallback({
    config: cfg,
    code: 'oauth_code_123',
    codeVerifier: 'verifier_123456789012345678901234567890123456',
    async fetchFn(url, init) {
      if (url === githubMod.GITHUB_TOKEN_URL) {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.code_verifier, 'verifier_123456789012345678901234567890123456');
        assert.equal(body.redirect_uri, 'http://localhost:4321/api/admin/auth/callback');
        return new Response(
          JSON.stringify({ access_token: 'gho_ephemeral_token', token_type: 'bearer' }),
          { status: 200 }
        );
      }
      assert.equal(url, githubMod.GITHUB_USER_URL);
      return new Response(JSON.stringify({ id: 987654321, login: 'CoderDebajyoti' }), {
        status: 200,
      });
    },
  });
  assert.deepEqual(okOutcome, {
    authorized: true,
    adminId: '987654321',
    login: 'CoderDebajyoti',
  });
  assert.equal('accessToken' in okOutcome, false);

  // 2. Different numeric ID even with matching username/login MUST fail
  const spoofedLoginOutcome = await githubMod.verifyGitHubAdminOAuthCallback({
    config: cfg,
    code: 'oauth_code_456',
    codeVerifier: 'verifier_123456789012345678901234567890123456',
    async fetchFn(url) {
      if (url === githubMod.GITHUB_TOKEN_URL) {
        return new Response(
          JSON.stringify({ access_token: 'gho_attacker_token', token_type: 'bearer' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ id: 111111111, login: 'CoderDebajyoti' }), {
        status: 200,
      });
    },
  });
  assert.deepEqual(spoofedLoginOutcome, {
    authorized: false,
    reason: 'forbidden_identity',
  });
});
