import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getD1Database } from '../../../lib/db.ts';
import { handleAutomation } from '../../../lib/admin/automation-http.ts';
export const prerender=false;
export const ALL: APIRoute=({request})=>handleAutomation(request,getD1Database(),(env as {AUTOMATION_SECRET?:string}).AUTOMATION_SECRET);
