import type { APIRoute } from 'astro';
import { logoutAdmin, methodNotAllowed } from '../../../../lib/auth/admin-http.ts';
import { readAdminRuntime } from '../../../../lib/auth/admin-runtime.ts';

export const prerender = false;
export const POST: APIRoute = ({ request }) => logoutAdmin(request, readAdminRuntime());
export const ALL: APIRoute = () => methodNotAllowed('POST');
