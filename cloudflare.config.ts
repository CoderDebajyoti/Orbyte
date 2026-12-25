import { bindings, defineConfig } from 'cf/config';

/**
 * Local simulation UUIDv4 so `astro dev`, `astro preview`, and `cf d1 migrations apply --local`
 * target the exact same local SQLite database under `.cloudflare/state/`.
 * Override via `CLOUDFLARE_D1_DATABASE_ID` when a remote Cloudflare D1 database is provisioned.
 */
const LOCAL_D1_DATABASE_ID = '00000000-0000-4000-8000-000000000001';

export default defineConfig({
  worker: {
    name: 'das-tech-notes',
    compatibilityDate: '2026-12-17',
    compatibilityFlags: ['nodejs_compat'],
    env: {
      DB: bindings.d1({
        name: 'das-tech-notes-db',
        id: process.env.CLOUDFLARE_D1_DATABASE_ID || LOCAL_D1_DATABASE_ID,
        dev: {
          remote: false,
        },
      }),
    },
  },
});
