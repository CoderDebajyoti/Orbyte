import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bindings, defineConfig, type ConfigContext } from 'cf/config';

/**
 * Local simulation UUIDv4 so `astro dev`, `astro preview`, and `cf d1 migrations apply --local`
 * target the exact same local SQLite database under `.cloudflare/state/`.
 * Override via `CLOUDFLARE_D1_DATABASE_ID` when a remote Cloudflare D1 database is provisioned.
 */
const LOCAL_D1_DATABASE_ID = '00000000-0000-4000-8000-000000000001';

function parseEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const entries: Record<string, string> = {};
  const content = readFileSync(filePath, 'utf8');

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    entries[key] = value;
  }

  return entries;
}

/**
 * Local environment loading rules:
 * - `astro dev` (`ctx.mode === 'development'`): merges `.env*` and `.dev.vars*`
 *   using precedence `process.env > .dev.vars.<mode> > .dev.vars > .env.<mode>.local > .env.<mode> > .env.local > .env`.
 * - `astro build` (`ctx.mode === 'production'`) and `astro preview` (`ctx.isPreview === true`):
 *   skips all local env/vars files so local configuration never leaks into
 *   `.cloudflare/output/v1/workers/default/worker.config.json`.
 * - Note for `astro preview`: Miniflare overlays `.dev.vars` onto `bindings.secret()`
 *   (`GITHUB_CLIENT_SECRET`, `SESSION_SECRET`), whereas `bindings.text()` values
 *   (`GITHUB_CLIENT_ID`, `ADMIN_GITHUB_ID`, `APP_ORIGIN`) are read at build time from
 *   `process.env`. Use `astro dev` for `.dev.vars`-based local OAuth testing, and set
 *   production secrets via `cf workers secrets update`.
 */
function loadNonProdLocalVars(ctx: ConfigContext): Record<string, string> {
  if (ctx.isPreview || ctx.mode === 'production') {
    return {};
  }

  const root = process.cwd();
  // Ordered lowest-to-highest priority so `.dev.vars*` overrides `.env*`.
  const lowToHighPriorityFiles = [
    '.env',
    '.env.local',
    ...(ctx.mode ? [`.env.${ctx.mode}`, `.env.${ctx.mode}.local`] : []),
    '.dev.vars',
    ...(ctx.mode ? [`.dev.vars.${ctx.mode}`] : []),
  ];

  const merged: Record<string, string> = {};
  for (const filename of lowToHighPriorityFiles) {
    const fullPath = resolve(root, filename);
    if (existsSync(fullPath)) {
      Object.assign(merged, parseEnvFile(fullPath));
    }
  }

  return merged;
}

function resolveTextBinding(
  key: string,
  localVars: Record<string, string>
): string {
  const fromProcess = process.env[key];
  if (typeof fromProcess === 'string' && fromProcess.length > 0) {
    return fromProcess;
  }
  return localVars[key] ?? '';
}

export default defineConfig((ctx) => {
  const localVars = loadNonProdLocalVars(ctx);

  return {
    worker: {
      name: 'orbyte',
      workersDev: true,
      previewUrls: false,
      compatibilityDate: '2026-12-17',
      compatibilityFlags: ['nodejs_compat'],
      env: {
        DB: bindings.d1({
          name: 'orbyte-db',
          id: process.env.CLOUDFLARE_D1_DATABASE_ID || LOCAL_D1_DATABASE_ID,
          dev: {
            remote: false,
          },
        }),
        GITHUB_CLIENT_ID: bindings.text(
          resolveTextBinding('GITHUB_CLIENT_ID', localVars)
        ),
        ADMIN_GITHUB_ID: bindings.text(
          resolveTextBinding('ADMIN_GITHUB_ID', localVars)
        ),
        APP_ORIGIN: bindings.text(
          resolveTextBinding('APP_ORIGIN', localVars)
        ),
        GITHUB_CLIENT_SECRET: bindings.secret(),
        SESSION_SECRET: bindings.secret(),
        AUTOMATION_SECRET: bindings.secret(),
        GITHUB_DISPATCH_TOKEN: bindings.secret(),
        AUTH_RATE_LIMIT: bindings.rateLimit({
          namespace: '1001',
          simple: {
            limit: 10,
            period: 60,
          },
        }),
      },
    },
  };
});
