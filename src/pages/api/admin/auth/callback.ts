import type { APIRoute } from 'astro';
import { finishGitHubLogin } from '../../../../lib/auth/admin-http.ts';
import { readAdminRuntime } from '../../../../lib/auth/admin-runtime.ts';

export const prerender = false;
export const GET: APIRoute = ({ request }) => finishGitHubLogin(request, readAdminRuntime());
export const ALL: APIRoute = ({ request }) => finishGitHubLogin(request, readAdminRuntime());
