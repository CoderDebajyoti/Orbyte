import { parsePositiveNumericId, type AuthConfig } from './config.ts';
import { constantTimeEqual } from './crypto.ts';

export const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
export const GITHUB_USER_URL = 'https://api.github.com/user';

const GITHUB_USER_AGENT = 'orbyte-auth';
const GITHUB_API_VERSION = '2022-11-28';
export const GITHUB_REQUEST_TIMEOUT_MS = 10_000;

export type GitHubAuthErrorCode =
  | 'TOKEN_EXCHANGE_FAILED'
  | 'USER_FETCH_FAILED'
  | 'GITHUB_TIMEOUT'
  | 'GITHUB_NETWORK_ERROR'
  | 'INVALID_GITHUB_IDENTITY'
  | 'INVALID_OAUTH_RESPONSE';

/**
 * Error raised when communicating with GitHub OAuth endpoints.
 * Deliberately excludes secrets, OAuth codes, and bearer tokens.
 */
export class GitHubAuthError extends Error {
  readonly code: GitHubAuthErrorCode;

  constructor(code: GitHubAuthErrorCode, message: string) {
    super(message);
    this.name = 'GitHubAuthError';
    this.code = code;
  }
}

export interface GitHubIdentity {
  id: string;
  login?: string;
}

export type AdminAuthorizationOutcome =
  | {
      authorized: true;
      adminId: string;
      login?: string;
    }
  | {
      authorized: false;
      reason: 'forbidden_identity';
    };

/**
 * Builds the GitHub OAuth authorization redirect URL using PKCE S256 and CSRF `state`.
 * Intentionally omits `scope` to request minimum privilege (read-only public user info
 * sufficient for reading the immutable numeric account `id` via `/user`).
 */
export function buildGitHubAuthorizeUrl(options: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const { clientId, redirectUri, state, codeChallenge } = options;
  if (!clientId || !redirectUri || !state || !codeChallenge) {
    throw new Error('Missing required GitHub OAuth authorize parameters.');
  }

  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = 'name' in error ? String(error.name) : '';
  return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * Executes an outbound GitHub API request with a bounded timeout and strict
 * non-sensitive error wrapping so credentials/tokens/codes never leak in errors.
 */
async function fetchGitHubJson(options: {
  url: string;
  init: RequestInit;
  fetchFn: typeof fetch;
  httpFailureCode: 'TOKEN_EXCHANGE_FAILED' | 'USER_FETCH_FAILED';
  endpointLabel: string;
  timeoutMs?: number;
}): Promise<Record<string, unknown>> {
  const {
    url,
    init,
    fetchFn,
    httpFailureCode,
    endpointLabel,
    timeoutMs = GITHUB_REQUEST_TIMEOUT_MS,
  } = options;

  const hasAbortTimeout =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';
  const fallbackController = hasAbortTimeout ? null : new AbortController();
  const timeoutHandle = fallbackController
    ? setTimeout(() => fallbackController.abort(), timeoutMs)
    : undefined;
  const signal = hasAbortTimeout
    ? AbortSignal.timeout(timeoutMs)
    : fallbackController!.signal;

  let response: Response;
  try {
    response = await fetchFn(url, { ...init, signal });
  } catch (error) {
    if (isAbortOrTimeoutError(error)) {
      throw new GitHubAuthError(
        'GITHUB_TIMEOUT',
        `GitHub ${endpointLabel} request timed out.`
      );
    }
    throw new GitHubAuthError(
      'GITHUB_NETWORK_ERROR',
      `Network error communicating with GitHub ${endpointLabel} endpoint.`
    );
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }

  if (!response.ok) {
    throw new GitHubAuthError(
      httpFailureCode,
      `GitHub ${endpointLabel} endpoint returned HTTP ${response.status}.`
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new GitHubAuthError(
      'INVALID_OAUTH_RESPONSE',
      `GitHub ${endpointLabel} endpoint returned invalid JSON.`
    );
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new GitHubAuthError(
      httpFailureCode === 'USER_FETCH_FAILED'
        ? 'INVALID_GITHUB_IDENTITY'
        : 'INVALID_OAUTH_RESPONSE',
      `Unexpected GitHub ${endpointLabel} payload.`
    );
  }

  return data as Record<string, unknown>;
}

/**
 * Exchanges a single-use GitHub authorization `code` and PKCE `code_verifier` for an
 * OAuth access token. The returned token must stay in server memory only and never be logged
 * or persisted.
 */
export async function exchangeGitHubCodeForToken(options: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const {
    clientId,
    clientSecret,
    code,
    redirectUri,
    codeVerifier,
    fetchFn = fetch,
  } = options;

  if (!code || !codeVerifier || !clientId || !clientSecret || !redirectUri) {
    throw new GitHubAuthError(
      'TOKEN_EXCHANGE_FAILED',
      'Missing required parameters for GitHub token exchange.'
    );
  }

  const record = await fetchGitHubJson({
    url: GITHUB_TOKEN_URL,
    fetchFn,
    httpFailureCode: 'TOKEN_EXCHANGE_FAILED',
    endpointLabel: 'token',
    init: {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': GITHUB_USER_AGENT,
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      }),
    },
  });

  if (typeof record.error === 'string' && record.error.length > 0) {
    throw new GitHubAuthError(
      'TOKEN_EXCHANGE_FAILED',
      `GitHub rejected the OAuth authorization code (${record.error}).`
    );
  }

  const tokenType =
    typeof record.token_type === 'string'
      ? record.token_type.toLowerCase()
      : '';
  const accessToken = record.access_token;

  if (
    tokenType !== 'bearer' ||
    typeof accessToken !== 'string' ||
    accessToken.trim().length === 0
  ) {
    throw new GitHubAuthError(
      'INVALID_OAUTH_RESPONSE',
      'GitHub token response omitted a valid bearer access token.'
    );
  }

  return accessToken;
}

/**
 * Fetches the authenticated user's profile from GitHub REST API and validates the
 * immutable numeric `id`.
 */
export async function fetchGitHubUser(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<GitHubIdentity> {
  if (!accessToken || typeof accessToken !== 'string') {
    throw new GitHubAuthError(
      'USER_FETCH_FAILED',
      'Missing GitHub access token for identity verification.'
    );
  }

  const record = await fetchGitHubJson({
    url: GITHUB_USER_URL,
    fetchFn,
    httpFailureCode: 'USER_FETCH_FAILED',
    endpointLabel: 'user',
    init: {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        'User-Agent': GITHUB_USER_AGENT,
      },
    },
  });

  if (typeof record.id !== 'number') {
    throw new GitHubAuthError(
      'INVALID_GITHUB_IDENTITY',
      'GitHub user response lacked a numeric id field.'
    );
  }

  const numericId = parsePositiveNumericId(record.id);
  if (!numericId) {
    throw new GitHubAuthError(
      'INVALID_GITHUB_IDENTITY',
      'GitHub user id is not a valid positive safe integer.'
    );
  }

  const login =
    typeof record.login === 'string' && record.login.trim().length > 0
      ? record.login.trim()
      : undefined;

  return {
    id: numericId,
    login,
  };
}

/**
 * Authorizes an admin strictly by comparing immutable positive numeric GitHub user IDs
 * in constant time. Never authorizes by username/login or email.
 */
export async function isAuthorizedGitHubAdmin(
  githubUserId: string | number | null | undefined,
  expectedAdminId: string
): Promise<boolean> {
  const actual = parsePositiveNumericId(githubUserId);
  const expected = parsePositiveNumericId(expectedAdminId);
  if (!actual || !expected) {
    return false;
  }
  return constantTimeEqual(actual, expected);
}

/**
 * Completes GitHub OAuth code exchange and numeric admin verification without
 * ever returning or persisting the OAuth access token.
 */
export async function verifyGitHubAdminOAuthCallback(options: {
  config: AuthConfig;
  code: string;
  codeVerifier: string;
  fetchFn?: typeof fetch;
}): Promise<AdminAuthorizationOutcome> {
  const { config, code, codeVerifier, fetchFn = fetch } = options;

  const accessToken = await exchangeGitHubCodeForToken({
    clientId: config.githubClientId,
    clientSecret: config.githubClientSecret,
    code,
    redirectUri: config.githubCallbackUrl,
    codeVerifier,
    fetchFn,
  });

  const identity = await fetchGitHubUser(accessToken, fetchFn);
  const allowed = await isAuthorizedGitHubAdmin(identity.id, config.adminGithubId);

  if (!allowed) {
    return {
      authorized: false,
      reason: 'forbidden_identity',
    };
  }

  return {
    authorized: true,
    adminId: identity.id,
    login: identity.login,
  };
}
