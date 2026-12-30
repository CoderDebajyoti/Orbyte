import { parsePositiveNumericId } from './config.ts';
import { parseCookieHeader, serializeCookie } from './cookies.ts';
import {
  constantTimeEqual,
  hmacSha256Hex,
  randomBytesBase64Url,
} from './crypto.ts';

export const SESSION_DOMAIN = 'orbyte-session-v1';
export const SESSION_TTL_SECONDS = 60 * 60; // 1 hour
export const SESSION_COOKIE_PATH = '/';

const RAW_SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43,128}$/;
const MAX_USER_AGENT_LENGTH = 256;

interface AdminSessionRow {
  id: string;
  admin_id: string;
  expires_at: string;
  created_at: string;
}

export interface AdminSession {
  adminId: string;
  expiresAt: string;
  createdAt: string;
}

export interface CreatedAdminSession {
  rawToken: string;
  expiresAt: string;
  setCookieHeader: string;
}

export type SessionInvalidReason =
  | 'missing_cookie'
  | 'malformed_token'
  | 'not_found_or_expired'
  | 'admin_mismatch';

export type AdminSessionValidationResult =
  | {
      authenticated: true;
      session: AdminSession;
    }
  | {
      authenticated: false;
      reason: SessionInvalidReason;
      shouldClearCookie: boolean;
      clearCookieHeader?: string;
    };

export function getSessionCookieName(isSecureOrigin: boolean): string {
  return isSecureOrigin ? '__Host-orbyte_session' : 'orbyte_session';
}

/**
 * Computes the domain-separated HMAC-SHA-256 hex digest stored in `admin_sessions.id`.
 * Raw session tokens must never be stored in D1.
 */
export async function hashSessionToken(
  rawToken: string,
  sessionSecret: string
): Promise<string> {
  if (!RAW_SESSION_TOKEN_RE.test(rawToken)) {
    throw new Error('Malformed session token format.');
  }
  return hmacSha256Hex(sessionSecret, SESSION_DOMAIN, rawToken);
}

export function sanitizeUserAgent(
  userAgent: string | null | undefined
): string | null {
  if (!userAgent || typeof userAgent !== 'string') {
    return null;
  }
  const cleaned = userAgent.replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!cleaned) {
    return null;
  }
  return cleaned.slice(0, MAX_USER_AGENT_LENGTH);
}

export function buildSetSessionCookie(
  rawToken: string,
  isSecureOrigin: boolean,
  ttlSeconds = SESSION_TTL_SECONDS
): string {
  return serializeCookie({
    name: getSessionCookieName(isSecureOrigin),
    value: rawToken,
    path: SESSION_COOKIE_PATH,
    maxAgeSeconds: ttlSeconds,
    httpOnly: true,
    secure: isSecureOrigin,
    sameSite: 'Lax',
  });
}

export function buildClearSessionCookie(isSecureOrigin: boolean): string {
  return serializeCookie({
    name: getSessionCookieName(isSecureOrigin),
    value: '',
    path: SESSION_COOKIE_PATH,
    maxAgeSeconds: 0,
    httpOnly: true,
    secure: isSecureOrigin,
    sameSite: 'Lax',
  });
}

/**
 * Deletes expired rows from `admin_sessions`.
 */
export async function purgeExpiredAdminSessions(
  db: D1Database,
  nowMs = Date.now()
): Promise<number> {
  const nowIso = new Date(nowMs).toISOString();
  const result = await db
    .prepare('DELETE FROM admin_sessions WHERE expires_at <= ?')
    .bind(nowIso)
    .run();
  return Number(result.meta?.changes ?? 0);
}

/**
 * Creates a new 256-bit admin session, persists only its HMAC-SHA-256 hash in D1,
 * and returns the `Set-Cookie` header containing the opaque raw token.
 */
export async function createAdminSession(options: {
  db: D1Database;
  adminId: string;
  sessionSecret: string;
  isSecureOrigin: boolean;
  userAgent?: string | null;
  nowMs?: number;
  ttlSeconds?: number;
}): Promise<CreatedAdminSession> {
  const {
    db,
    adminId,
    sessionSecret,
    isSecureOrigin,
    userAgent,
    nowMs = Date.now(),
    ttlSeconds = SESSION_TTL_SECONDS,
  } = options;

  const validatedAdminId = parsePositiveNumericId(adminId);
  if (!validatedAdminId) {
    throw new Error('Cannot create session for invalid numeric admin ID.');
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError('Session TTL must be a positive integer number of seconds.');
  }

  await purgeExpiredAdminSessions(db, nowMs);

  const rawToken = randomBytesBase64Url(32);
  const tokenHash = await hashSessionToken(rawToken, sessionSecret);
  const sessionTtl = Math.min(ttlSeconds, SESSION_TTL_SECONDS);
  const expiresAt = new Date(nowMs + sessionTtl * 1000).toISOString();
  const cleanUserAgent = sanitizeUserAgent(userAgent);

  await db
    .prepare(
      `INSERT INTO admin_sessions (id, admin_id, expires_at, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(tokenHash, validatedAdminId, expiresAt, cleanUserAgent, new Date(nowMs).toISOString())
    .run();

  return {
    rawToken,
    expiresAt,
    setCookieHeader: buildSetSessionCookie(rawToken, isSecureOrigin, sessionTtl),
  };
}

/**
 * Validates an incoming admin session cookie against D1 and confirms the stored
 * `admin_id` still matches the configured `expectedAdminId`.
 */
export async function validateAdminSession(options: {
  db: D1Database;
  cookieHeader: string | null | undefined;
  sessionSecret: string;
  expectedAdminId: string;
  isSecureOrigin: boolean;
  nowMs?: number;
}): Promise<AdminSessionValidationResult> {
  const {
    db,
    cookieHeader,
    sessionSecret,
    expectedAdminId,
    isSecureOrigin,
    nowMs = Date.now(),
  } = options;

  const validatedExpectedId = parsePositiveNumericId(expectedAdminId);
  if (!validatedExpectedId) {
    throw new Error('Expected admin ID must be a valid positive numeric ID.');
  }

  const cookies = parseCookieHeader(cookieHeader);
  const rawToken = cookies.get(getSessionCookieName(isSecureOrigin));
  if (!rawToken) {
    return {
      authenticated: false,
      reason: 'missing_cookie',
      shouldClearCookie: false,
    };
  }

  if (!RAW_SESSION_TOKEN_RE.test(rawToken)) {
    return {
      authenticated: false,
      reason: 'malformed_token',
      shouldClearCookie: true,
      clearCookieHeader: buildClearSessionCookie(isSecureOrigin),
    };
  }

  const tokenHash = await hashSessionToken(rawToken, sessionSecret);
  const nowIso = new Date(nowMs).toISOString();

  const row = await db
    .prepare(
      `SELECT id, admin_id, expires_at, created_at
       FROM admin_sessions
       WHERE id = ? AND expires_at > ?
       LIMIT 1`
    )
    .bind(tokenHash, nowIso)
    .first<AdminSessionRow>();

  if (!row) {
    return {
      authenticated: false,
      reason: 'not_found_or_expired',
      shouldClearCookie: true,
      clearCookieHeader: buildClearSessionCookie(isSecureOrigin),
    };
  }

  const createdAtMs = Date.parse(row.created_at);
  const expiresAtMs = Math.min(Date.parse(row.expires_at), createdAtMs + SESSION_TTL_SECONDS * 1000);
  if (!Number.isFinite(createdAtMs) || createdAtMs > nowMs || !Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
    return {
      authenticated: false,
      reason: 'not_found_or_expired',
      shouldClearCookie: true,
      clearCookieHeader: buildClearSessionCookie(isSecureOrigin),
    };
  }

  const adminMatches = await constantTimeEqual(row.admin_id, validatedExpectedId);
  if (!adminMatches) {
    return {
      authenticated: false,
      reason: 'admin_mismatch',
      shouldClearCookie: true,
      clearCookieHeader: buildClearSessionCookie(isSecureOrigin),
    };
  }

  return {
    authenticated: true,
    session: {
      adminId: row.admin_id,
      expiresAt: new Date(expiresAtMs).toISOString(),
      createdAt: row.created_at,
    },
  };
}

/**
 * Deletes the hashed session row in D1 and returns an expired `Set-Cookie` header.
 */
export async function revokeAdminSession(options: {
  db: D1Database;
  cookieHeader: string | null | undefined;
  sessionSecret: string;
  isSecureOrigin: boolean;
}): Promise<{ clearCookieHeader: string }> {
  const { db, cookieHeader, sessionSecret, isSecureOrigin } = options;

  const cookies = parseCookieHeader(cookieHeader);
  const rawToken = cookies.get(getSessionCookieName(isSecureOrigin));

  if (rawToken && RAW_SESSION_TOKEN_RE.test(rawToken)) {
    const tokenHash = await hashSessionToken(rawToken, sessionSecret);
    await db
      .prepare('DELETE FROM admin_sessions WHERE id = ?')
      .bind(tokenHash)
      .run();
  }

  return {
    clearCookieHeader: buildClearSessionCookie(isSecureOrigin),
  };
}
