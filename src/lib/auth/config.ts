import { env as workerEnv } from 'cloudflare:workers';

export type AuthConfigErrorCode = 'AUTH_CONFIG_MISSING' | 'AUTH_CONFIG_INVALID';

/**
 * Error thrown when authentication environment configuration is missing or malformed.
 * Messages are intentionally generic and never include secret values.
 */
export class AuthConfigError extends Error {
  readonly code: AuthConfigErrorCode;

  constructor(code: AuthConfigErrorCode, message: string) {
    super(message);
    this.name = 'AuthConfigError';
    this.code = code;
  }
}

export interface AuthConfig {
  githubClientId: string;
  githubClientSecret: string;
  adminGithubId: string;
  sessionSecret: string;
  appOrigin: string;
  isSecureOrigin: boolean;
  githubCallbackUrl: string;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  unavailable: boolean;
}

const MIN_SESSION_SECRET_LENGTH = 43;
const SESSION_SECRET_RE = /^[A-Za-z0-9_-]{43,}$/;
const POSITIVE_INT_STRING_RE = /^[1-9]\d{0,19}$/;
const LOCAL_HTTP_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Validates and normalizes an immutable numeric GitHub user ID.
 * Rejects usernames, negative values, zero, leading zeros, and non-integers.
 */
export function parsePositiveNumericId(
  value: string | number | null | undefined
): string | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) {
      return null;
    }
    return String(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!POSITIVE_INT_STRING_RE.test(trimmed)) {
      return null;
    }
    return trimmed;
  }
  return null;
}

/**
 * Validates `APP_ORIGIN` strictly so OAuth callback URLs never depend on
 * untrusted incoming `Host` or `X-Forwarded-Host` headers.
 */
export function validateAppOrigin(rawOrigin: string): {
  origin: string;
  isSecure: boolean;
} {
  const trimmed = rawOrigin.trim();
  if (!trimmed) {
    throw new AuthConfigError('AUTH_CONFIG_MISSING', 'APP_ORIGIN is not configured.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AuthConfigError('AUTH_CONFIG_INVALID', 'APP_ORIGIN must be a valid URL.');
  }

  if (
    !parsed.hostname ||
    parsed.hostname.includes('*') ||
    !/^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])$/i.test(parsed.hostname)
  ) {
    throw new AuthConfigError(
      'AUTH_CONFIG_INVALID',
      'APP_ORIGIN hostname is invalid.'
    );
  }
  if (parsed.username || parsed.password) {
    throw new AuthConfigError(
      'AUTH_CONFIG_INVALID',
      'APP_ORIGIN must not include credentials.'
    );
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new AuthConfigError(
      'AUTH_CONFIG_INVALID',
      'APP_ORIGIN must be an origin without path, query, or hash.'
    );
  }

  if (parsed.protocol === 'https:') {
    return { origin: parsed.origin, isSecure: true };
  }

  if (
    parsed.protocol === 'http:' &&
    LOCAL_HTTP_HOSTNAMES.has(parsed.hostname.toLowerCase())
  ) {
    return { origin: parsed.origin, isSecure: false };
  }

  throw new AuthConfigError(
    'AUTH_CONFIG_INVALID',
    'APP_ORIGIN must use HTTPS unless targeting localhost loopback.'
  );
}

function readEnvObject(
  envOverride?: Partial<Cloudflare.Env>
): Partial<Cloudflare.Env> {
  if (envOverride) {
    return envOverride;
  }
  return (workerEnv as Partial<Cloudflare.Env> | undefined) ?? {};
}

/**
 * Loads and validates all authentication bindings from Cloudflare environment
 * bindings, failing closed on missing or unsafe values.
 */
export function getAuthConfig(envOverride?: Partial<Cloudflare.Env>): AuthConfig {
  const env = readEnvObject(envOverride);

  const githubClientId = (env.GITHUB_CLIENT_ID ?? '').trim();
  if (!githubClientId) {
    throw new AuthConfigError(
      'AUTH_CONFIG_MISSING',
      'GITHUB_CLIENT_ID is not configured.'
    );
  }

  const githubClientSecret = (env.GITHUB_CLIENT_SECRET ?? '').trim();
  if (!githubClientSecret) {
    throw new AuthConfigError(
      'AUTH_CONFIG_MISSING',
      'GITHUB_CLIENT_SECRET is not configured.'
    );
  }

  const adminGithubId = parsePositiveNumericId(env.ADMIN_GITHUB_ID);
  if (!adminGithubId) {
    throw new AuthConfigError(
      'AUTH_CONFIG_INVALID',
      'ADMIN_GITHUB_ID must be a valid positive numeric GitHub user ID.'
    );
  }

  const sessionSecret = env.SESSION_SECRET ?? '';
  if (!sessionSecret) {
    throw new AuthConfigError(
      'AUTH_CONFIG_MISSING',
      'SESSION_SECRET is not configured.'
    );
  }
  if (
    sessionSecret !== sessionSecret.trim() ||
    sessionSecret.length < MIN_SESSION_SECRET_LENGTH ||
    !SESSION_SECRET_RE.test(sessionSecret)
  ) {
    throw new AuthConfigError(
      'AUTH_CONFIG_INVALID',
      'SESSION_SECRET must be at least 43 valid Base64URL characters ([A-Za-z0-9_-]) without whitespace.'
    );
  }

  const { origin: appOrigin, isSecure: isSecureOrigin } = validateAppOrigin(
    env.APP_ORIGIN ?? ''
  );

  return {
    githubClientId,
    githubClientSecret,
    adminGithubId,
    sessionSecret,
    appOrigin,
    isSecureOrigin,
    githubCallbackUrl: `${appOrigin}/api/admin/auth/callback`,
  };
}

/**
 * Non-throwing wrapper around `getAuthConfig()` for fail-closed checks.
 */
export function tryGetAuthConfig(
  envOverride?: Partial<Cloudflare.Env>
): AuthConfig | null {
  try {
    return getAuthConfig(envOverride);
  } catch {
    return null;
  }
}

/**
 * Checks whether an incoming request satisfies strict same-origin validation
 * against `trustedOrigin` for mutating endpoints.
 */
export function isTrustedSameOriginRequest(
  request: Request,
  trustedOrigin: string
): boolean {
  const originHeader = request.headers.get('origin');
  if (originHeader) {
    try {
      return new URL(originHeader).origin === trustedOrigin;
    } catch {
      return false;
    }
  }

  const secFetchSite = request.headers.get('sec-fetch-site');
  const refererHeader = request.headers.get('referer');
  if (secFetchSite === 'same-origin' && refererHeader) {
    try {
      return new URL(refererHeader).origin === trustedOrigin;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Extracts client IP from Cloudflare's edge header when present, falling back to
 * a bounded local key in dev/test where `CF-Connecting-IP` is not injected.
 */
export function getRateLimitClientKey(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp && cfIp.length <= 64) {
    return `auth:${cfIp}`;
  }
  return 'auth:local-loopback';
}

/**
 * Applies Cloudflare's Rate Limiting binding as an additional layer of defense
 * on authentication routes.
 */
export async function checkAuthRateLimit(
  request: Request,
  rateLimiterOverride?: RateLimit | null
): Promise<RateLimitCheckResult> {
  const limiter =
    rateLimiterOverride === undefined
      ? readEnvObject().AUTH_RATE_LIMIT ?? null
      : rateLimiterOverride;

  if (!limiter) {
    return { allowed: true, unavailable: true };
  }

  try {
    const outcome = await limiter.limit({
      key: getRateLimitClientKey(request),
    });
    return {
      allowed: Boolean(outcome.success),
      unavailable: false,
    };
  } catch (error) {
    console.warn('[auth] Rate limit binding check failed:', error);
    return { allowed: true, unavailable: true };
  }
}
