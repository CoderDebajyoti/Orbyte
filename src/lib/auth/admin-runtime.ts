import { getD1Database } from '../db.ts';
import { checkAuthRateLimit, tryGetAuthConfig } from './config.ts';
import type { AdminDependencies } from './admin-http.ts';

export function readAdminRuntime(): AdminDependencies {
  return { config: tryGetAuthConfig(), db: getD1Database(), rateLimit: checkAuthRateLimit };
}
