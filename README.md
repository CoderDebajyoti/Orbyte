# Orbyte

**ORBYTE** — *Explore what moves the future.*

Orbyte is an independent technology publication exploring the technologies shaping our world, from artificial intelligence and software engineering to robotics, cybersecurity, space exploration, semiconductors, and emerging innovations across India and globally.

## Stack

- **Framework**: Astro 7 (`output: 'server'`) with `@astrojs/cloudflare`
- **Runtime & Database**: Cloudflare Workers and Cloudflare D1
- **Authentication Foundation**: Web Crypto PKCE S256 GitHub OAuth and D1-backed HMAC-SHA-256 session storage

## Project Structure

```text
├── migrations/          # Cloudflare D1 SQLite migrations
├── public/              # Brand icons, web manifest, and editorial SVG assets
├── scripts/             # Local D1 seeding utilities
├── src/
│   ├── components/      # Header, Hero, Sidebar, Article cards, Footer, OrbyteMark
│   ├── data/            # Site configuration and fallback demonstration articles
│   ├── layouts/         # Base editorial layout and metadata
│   ├── lib/             # D1 repository and Web Crypto authentication helpers
│   ├── pages/           # Homepage, dynamic article detail routes, and 404
│   └── styles/          # Global editorial design tokens
└── tests/               # Node Web Crypto & SQLite authentication security tests
```

## Local Development Commands

| Command                    | Action                                             |
| :------------------------- | :------------------------------------------------- |
| `npm run dev`              | Start the local Astro + Cloudflare Workers server  |
| `npm run db:migrate:local` | Apply D1 schema migrations to local SQLite         |
| `npm run db:seed:local`    | Seed demonstration articles idempotently into D1   |
| `npm run cf:types`         | Regenerate `.cloudflare/types/index.d.ts`          |
| `npx tsc --noEmit`         | Run strict TypeScript typechecking                 |
| `node --test`              | Run authentication and cryptographic unit tests    |
| `npm run build`            | Build the production SSR bundle into `./dist/`     |


## Admin authentication (Milestone 2)

- Open `/admin` to reach the protected Content Studio; unauthenticated visitors are redirected to `/admin/login`.
- Configure a local-only GitHub OAuth App with callback `<APP_ORIGIN>/api/admin/auth/callback`, copy `.env.example` to gitignored `.dev.vars`, and fill the required bindings. Use an immutable numeric GitHub user ID. Generate a 256-bit session secret locally; keep all secret values private and out of commits.
- Start with `npm run dev -- --background` and use the exact configured origin. GitHub OAuth uses PKCE and signed state, D1 stores hashed session tokens, and logout accepts same-origin POST only.
- Run `node --test tests/auth-security.test.mjs tests/admin-flow.test.mjs`, `npm run cf:types`, `npx tsc --noEmit` and `npm run build` before review. The real OAuth round trip requires configured credentials; automated tests mock GitHub and use isolated in-memory SQLite.
- Article CRUD, automatic publishing, and analytics remain planned; they are not implemented by the dashboard shell.

## Article management
Open /admin/articles after signing in. Create a draft, edit it, publish with at least one reference and article section, or archive (no permanent deletion). The editor enforces a 50-word summary, preserves existing slugs, and writes articles and sources atomically to D1. New references are not automatically verified. Published articles have manual Share to X and LinkedIn composers in the private editor. Sharing requires the public HTTPS APP_ORIGIN; no post is sent automatically. Article type distinguishes news from GitHub commit updates and highlights the latter only in the private dashboard. Apply migration 0002 before using the updated editor. Automation target: one article daily, including up to two meaningful GitHub commit updates per week. Automation is implemented locally and disabled by default; see [free daily automation setup](docs/automation.md). Analytics remains planned. Test with node --test tests/admin-articles.test.mjs.