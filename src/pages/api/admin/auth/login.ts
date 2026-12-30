import type { APIRoute } from 'astro';
import { startGitHubLogin, methodNotAllowed } from '../../../../lib/auth/admin-http.ts';
import { readAdminRuntime } from '../../../../lib/auth/admin-runtime.ts';

export const prerender = false;
export const GET: APIRoute = ({ request }) => startGitHubLogin(request, readAdminRuntime());
export const ALL: APIRoute = () => methodNotAllowed('GET');
