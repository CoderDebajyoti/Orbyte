import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'das-tech-notes',
    compatibilityDate: '2026-12-17',
    compatibilityFlags: ['nodejs_compat'],
    env: {
      DB: bindings.d1({
        name: 'das-tech-notes-db',
        dev: {
          remote: false,
        },
      }),
    },
  },
});
