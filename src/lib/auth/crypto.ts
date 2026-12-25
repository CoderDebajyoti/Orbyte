const textEncoder = new TextEncoder();

export const DEFAULT_TOKEN_BYTE_LENGTH = 32;

/**
 * Generates cryptographically secure random bytes using Web Crypto and encodes
 * them as unpadded Base64URL.
 */
export function randomBytesBase64Url(
  byteLength = DEFAULT_TOKEN_BYTE_LENGTH
): string {
  if (!Number.isInteger(byteLength) || byteLength < 16 || byteLength > 256) {
    throw new RangeError('Token byte length must be an integer between 16 and 256.');
  }
  const bytes = new Uint8Array(new ArrayBuffer(byteLength));
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/**
 * Encodes bytes as unpadded Base64URL (`[A-Za-z0-9_-]`).
 */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Decodes a strict unpadded Base64URL string into bytes.
 */
export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  if (typeof input !== 'string' || input.length === 0 || !/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error('Malformed Base64URL input.');
  }
  const mod = input.length % 4;
  if (mod === 1) {
    throw new Error('Invalid Base64URL length.');
  }
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') +
    (mod === 0 ? '' : '='.repeat(4 - mod));

  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes bytes as lowercase hexadecimal.
 */
export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Encodes a UTF-8 string into `Uint8Array<ArrayBuffer>` compatible with Web Crypto.
 */
export function utf8Encode(value: string): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(value);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const copy = new Uint8Array(buffer);
  copy.set(encoded);
  return copy;
}

/**
 * Computes the Base64URL-encoded SHA-256 digest of a UTF-8 string (used for PKCE S256).
 */
export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8Encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

/**
 * Generates an RFC 7636 PKCE verifier (256-bit / 43-char Base64URL) and S256 challenge.
 */
export async function generatePkcePair(): Promise<PkcePair> {
  const codeVerifier = randomBytesBase64Url(32);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
  };
}

/**
 * Frames domain and payload with an explicit length prefix so tags across
 * independent security domains can never collide.
 */
function frameDomainPayload(
  domain: string,
  payload: string
): Uint8Array<ArrayBuffer> {
  if (!domain || domain.includes(':') || domain.includes('\0')) {
    throw new Error('Invalid HMAC domain separation label.');
  }
  return utf8Encode(`${domain.length}:${domain}\0${payload}`);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('HMAC secret must not be empty.');
  }
  return crypto.subtle.importKey(
    'raw',
    utf8Encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/**
 * Computes a domain-separated HMAC-SHA-256 signature as lowercase hex (64 chars).
 */
export async function hmacSha256Hex(
  secret: string,
  domain: string,
  payload: string
): Promise<string> {
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    frameDomainPayload(domain, payload)
  );
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Computes a domain-separated HMAC-SHA-256 signature as unpadded Base64URL.
 */
export async function hmacSha256Base64Url(
  secret: string,
  domain: string,
  payload: string
): Promise<string> {
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    frameDomainPayload(domain, payload)
  );
  return base64UrlEncode(new Uint8Array(signature));
}

/**
 * Verifies a domain-separated HMAC-SHA-256 Base64URL signature using Web Crypto's
 * constant-time MAC verification.
 */
export async function verifyHmacSha256Base64Url(
  secret: string,
  domain: string,
  payload: string,
  signatureBase64Url: string
): Promise<boolean> {
  let sigBytes: Uint8Array<ArrayBuffer>;
  try {
    sigBytes = base64UrlDecode(signatureBase64Url);
  } catch {
    return false;
  }
  if (sigBytes.byteLength !== 32) {
    return false;
  }
  const key = await importHmacKey(secret);
  return crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    frameDomainPayload(domain, payload)
  );
}

/**
 * Compares two strings in constant time by hashing both inputs to fixed 32-byte
 * SHA-256 digests and comparing every byte alongside length equality.
 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const aBytes = utf8Encode(a);
  const bBytes = utf8Encode(b);
  const [aDigest, bDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', aBytes),
    crypto.subtle.digest('SHA-256', bBytes),
  ]);

  const aView = new Uint8Array(aDigest);
  const bView = new Uint8Array(bDigest);
  let diff = aBytes.byteLength ^ bBytes.byteLength;
  for (let i = 0; i < 32; i++) {
    diff |= aView[i] ^ bView[i];
  }
  return diff === 0;
}
