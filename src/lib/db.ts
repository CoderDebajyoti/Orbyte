import { env } from 'cloudflare:workers';

/**
 * Retrieves the Cloudflare D1 `DB` binding via Astro 7 / @astrojs/cloudflare 15's
 * `cloudflare:workers` runtime module. Returns `null` if unavailable outside workerd.
 */
export function getD1Database(): D1Database | null {
  try {
    const db = (env as Partial<Cloudflare.Env> | undefined)?.DB;
    if (!db) {
      console.warn(
        '[db] Cloudflare D1 binding `DB` is unavailable in the current runtime environment.'
      );
      return null;
    }
    return db;
  } catch (error) {
    console.warn('[db] Failed to access `cloudflare:workers` env.DB:', error);
    return null;
  }
}

/**
 * Returns true when an error indicates the D1 schema has not been initialized yet.
 */
export function isSchemaUninitializedError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : String(error ?? '');
  return /no such table:\s*(articles|article_sources)\b/i.test(message);
}
