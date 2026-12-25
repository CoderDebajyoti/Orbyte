export type CookieSameSite = 'Lax' | 'Strict' | 'None';

export interface CookieSerializeOptions {
  name: string;
  value: string;
  path: string;
  maxAgeSeconds: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: CookieSameSite;
}

const COOKIE_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const COOKIE_VALUE_RE = /^[A-Za-z0-9._~-]*$/;

/**
 * Parses a raw `Cookie` HTTP header into a map preserving the first value seen
 * for each cookie name.
 */
export function parseCookieHeader(
  header: string | null | undefined
): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header || typeof header !== 'string') {
    return cookies;
  }

  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();
    if (!name || cookies.has(name)) continue;
    cookies.set(name, value);
  }

  return cookies;
}

/**
 * Serializes a host-only cookie header without `Domain`, enforcing strict
 * `HttpOnly`, `SameSite`, and `Secure` attributes.
 */
export function serializeCookie(options: CookieSerializeOptions): string {
  const {
    name,
    value,
    path,
    maxAgeSeconds,
    httpOnly = true,
    secure = true,
    sameSite = 'Lax',
  } = options;

  if (!COOKIE_NAME_RE.test(name)) {
    throw new Error(`Invalid cookie name: ${name}`);
  }
  if (!COOKIE_VALUE_RE.test(value)) {
    throw new Error('Cookie value contains disallowed characters.');
  }
  if (!path.startsWith('/')) {
    throw new Error('Cookie path must start with `/`.');
  }
  if (name.startsWith('__Host-') && (!secure || path !== '/')) {
    throw new Error('`__Host-` cookies require `Secure` and `Path=/`.');
  }
  if (name.startsWith('__Secure-') && !secure) {
    throw new Error('`__Secure-` cookies require `Secure`.');
  }

  const normalizedMaxAge = Math.max(0, Math.floor(maxAgeSeconds));
  const parts = [
    `${name}=${value}`,
    `Path=${path}`,
    `Max-Age=${normalizedMaxAge}`,
    `SameSite=${sameSite}`,
  ];

  if (normalizedMaxAge === 0) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (httpOnly) {
    parts.push('HttpOnly');
  }
  if (secure) {
    parts.push('Secure');
  }

  return parts.join('; ');
}
