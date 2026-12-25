import { parseCookieHeader, serializeCookie } from './cookies.ts';
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  generatePkcePair,
  hmacSha256Base64Url,
  randomBytesBase64Url,
  utf8Encode,
  verifyHmacSha256Base64Url,
} from './crypto.ts';

export const OAUTH_STATE_DOMAIN = 'orbyte-oauth-state-v1';
export const OAUTH_STATE_TTL_SECONDS = 300;
export const OAUTH_STATE_COOKIE_PATH = '/api/admin/auth/callback';

const MAX_CLOCK_SKEW_MS = 5_000;
const MAX_COOKIE_VALUE_LENGTH = 2048;
const SAFE_ADMIN_PATH_RE =
  /^\/admin(?:\/[A-Za-z0-9._~/-]*)?(?:\?[A-Za-z0-9._~=&%-]*)?$/;

interface OAuthStatePayload {
  v: 1;
  state: string;
  codeVerifier: string;
  issuedAt: number;
  expiresAt: number;
  nextPath: string;
}

export interface CreateOAuthTransactionOptions {
  sessionSecret: string;
  isSecureOrigin: boolean;
  nextPath?: string | null;
  nowMs?: number;
}

export interface OAuthTransaction {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  expiresAt: number;
  nextPath: string;
  setCookieHeader: string;
}

export type OAuthStateFailureReason =
  | 'missing_cookie'
  | 'missing_state'
  | 'malformed'
  | 'bad_signature'
  | 'expired'
  | 'state_mismatch';

export type OAuthStateVerificationResult =
  | {
      valid: true;
      codeVerifier: string;
      nextPath: string;
    }
  | {
      valid: false;
      reason: OAuthStateFailureReason;
    };

export function getOAuthStateCookieName(isSecureOrigin: boolean): string {
  return isSecureOrigin ? '__Secure-orbyte_oauth' : 'orbyte_oauth';
}

/**
 * Restricts post-login redirects strictly to normalized relative `/admin` paths.
 */
export function sanitizeAdminRedirectPath(
  candidate: string | null | undefined
): string {
  if (!candidate || typeof candidate !== 'string') {
    return '/admin';
  }
  const trimmed = candidate.trim();
  if (
    trimmed.includes('//') ||
    trimmed.includes('\\') ||
    trimmed.includes('@') ||
    trimmed.includes('..') ||
    /%2e/i.test(trimmed) ||
    !SAFE_ADMIN_PATH_RE.test(trimmed)
  ) {
    return '/admin';
  }

  try {
    const resolved = new URL(trimmed, 'https://orbyte.invalid');
    if (
      resolved.origin !== 'https://orbyte.invalid' ||
      (resolved.pathname !== '/admin' && !resolved.pathname.startsWith('/admin/'))
    ) {
      return '/admin';
    }
    return `${resolved.pathname}${resolved.search}`;
  } catch {
    return '/admin';
  }
}

/**
 * Creates an HMAC-signed, PKCE S256-bound OAuth state transaction and its
 * scoped `HttpOnly` cookie.
 */
export async function createOAuthTransaction(
  options: CreateOAuthTransactionOptions
): Promise<OAuthTransaction> {
  const {
    sessionSecret,
    isSecureOrigin,
    nextPath: rawNextPath,
    nowMs = Date.now(),
  } = options;

  const state = randomBytesBase64Url(32);
  const pkce = await generatePkcePair();
  const nextPath = sanitizeAdminRedirectPath(rawNextPath);
  const expiresAt = nowMs + OAUTH_STATE_TTL_SECONDS * 1000;

  const payload: OAuthStatePayload = {
    v: 1,
    state,
    codeVerifier: pkce.codeVerifier,
    issuedAt: nowMs,
    expiresAt,
    nextPath,
  };

  const encodedPayload = base64UrlEncode(utf8Encode(JSON.stringify(payload)));
  const signature = await hmacSha256Base64Url(
    sessionSecret,
    OAUTH_STATE_DOMAIN,
    encodedPayload
  );
  const cookieValue = `${encodedPayload}.${signature}`;

  const setCookieHeader = serializeCookie({
    name: getOAuthStateCookieName(isSecureOrigin),
    value: cookieValue,
    path: OAUTH_STATE_COOKIE_PATH,
    maxAgeSeconds: OAUTH_STATE_TTL_SECONDS,
    httpOnly: true,
    secure: isSecureOrigin,
    sameSite: 'Lax',
  });

  return {
    state,
    codeVerifier: pkce.codeVerifier,
    codeChallenge: pkce.codeChallenge,
    codeChallengeMethod: pkce.codeChallengeMethod,
    expiresAt,
    nextPath,
    setCookieHeader,
  };
}

/**
 * Builds an expiration header that immediately clears the OAuth transaction cookie.
 */
export function buildClearOAuthStateCookie(isSecureOrigin: boolean): string {
  return serializeCookie({
    name: getOAuthStateCookieName(isSecureOrigin),
    value: '',
    path: OAUTH_STATE_COOKIE_PATH,
    maxAgeSeconds: 0,
    httpOnly: true,
    secure: isSecureOrigin,
    sameSite: 'Lax',
  });
}

function isValidOAuthPayload(value: unknown): value is OAuthStatePayload {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    obj.v === 1 &&
    typeof obj.state === 'string' &&
    obj.state.length >= 32 &&
    obj.state.length <= 256 &&
    typeof obj.codeVerifier === 'string' &&
    obj.codeVerifier.length >= 43 &&
    obj.codeVerifier.length <= 128 &&
    typeof obj.issuedAt === 'number' &&
    Number.isFinite(obj.issuedAt) &&
    typeof obj.expiresAt === 'number' &&
    Number.isFinite(obj.expiresAt) &&
    typeof obj.nextPath === 'string'
  );
}

/**
 * Verifies the HMAC-signed OAuth state cookie, expiration, and constant-time
 * equality with the callback `state` query parameter.
 */
export async function verifyOAuthStateCookie(options: {
  cookieHeader: string | null | undefined;
  queryState: string | null | undefined;
  sessionSecret: string;
  isSecureOrigin: boolean;
  nowMs?: number;
}): Promise<OAuthStateVerificationResult> {
  const {
    cookieHeader,
    queryState,
    sessionSecret,
    isSecureOrigin,
    nowMs = Date.now(),
  } = options;

  if (!queryState || typeof queryState !== 'string' || queryState.length < 32 || queryState.length > 256) {
    return { valid: false, reason: 'missing_state' };
  }

  const cookies = parseCookieHeader(cookieHeader);
  const rawCookie = cookies.get(getOAuthStateCookieName(isSecureOrigin));
  if (!rawCookie) {
    return { valid: false, reason: 'missing_cookie' };
  }
  if (rawCookie.length > MAX_COOKIE_VALUE_LENGTH) {
    return { valid: false, reason: 'malformed' };
  }

  const dotIndex = rawCookie.indexOf('.');
  if (dotIndex <= 0 || rawCookie.indexOf('.', dotIndex + 1) !== -1) {
    return { valid: false, reason: 'malformed' };
  }

  const encodedPayload = rawCookie.slice(0, dotIndex);
  const signature = rawCookie.slice(dotIndex + 1);

  const signatureValid = await verifyHmacSha256Base64Url(
    sessionSecret,
    OAUTH_STATE_DOMAIN,
    encodedPayload,
    signature
  );
  if (!signatureValid) {
    return { valid: false, reason: 'bad_signature' };
  }

  let decoded: unknown;
  try {
    const jsonBytes = base64UrlDecode(encodedPayload);
    decoded = JSON.parse(new TextDecoder().decode(jsonBytes));
  } catch {
    return { valid: false, reason: 'malformed' };
  }

  if (!isValidOAuthPayload(decoded)) {
    return { valid: false, reason: 'malformed' };
  }

  if (nowMs > decoded.expiresAt || decoded.issuedAt > nowMs + MAX_CLOCK_SKEW_MS) {
    return { valid: false, reason: 'expired' };
  }

  const stateMatches = await constantTimeEqual(queryState, decoded.state);
  if (!stateMatches) {
    return { valid: false, reason: 'state_mismatch' };
  }

  return {
    valid: true,
    codeVerifier: decoded.codeVerifier,
    nextPath: sanitizeAdminRedirectPath(decoded.nextPath),
  };
}
