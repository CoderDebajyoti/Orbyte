# Orbyte

**ORBYTE** — *Explore what moves the future.*

Orbyte is an independent technology publication built with Astro 7 SSR on Cloudflare Workers and Cloudflare D1. It covers artificial intelligence, software engineering, robotics, cybersecurity, cloud infrastructure, space research, semiconductors, and innovation across India and globally, alongside a private GitHub-authenticated Content Studio, a public project activity archive, and a supervised daily editorial automation pipeline.


**Live publication:** [orbyte.debajyoti-475.workers.dev](https://orbyte.debajyoti-475.workers.dev/) · [My Activity archive](https://orbyte.debajyoti-475.workers.dev/activity)

**Author:** [GitHub](https://github.com/CoderDebajyoti) · [LinkedIn](https://www.linkedin.com/in/debajyoti-das-76a9aa284/) · [X](https://x.com/db0zoti/) · [Instagram](https://www.instagram.com/dbo.zoti/)

---

## Table of Contents

- [Current Development Status](#current-development-status)
- [Key Features](#key-features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Directory Structure](#project-directory-structure)
- [Prerequisites](#prerequisites)
- [Installation and Setup](#installation-and-setup)
- [Environment Variables and Bindings](#environment-variables-and-bindings)
- [Running the Project Locally](#running-the-project-locally)
- [Routes and API Reference](#routes-and-api-reference)
- [Testing and Validation](#testing-and-validation)
- [Deployment](#deployment)
- [Known Limitations and Roadmap](#known-limitations-and-roadmap)
- [License and Maintainer](#license-and-maintainer)

---

## Current Development Status

Orbyte is **deployed to Cloudflare Workers** at the live URL above. Production D1 and GitHub OAuth are configured; the owner has verified production admin sign-in. The first production automation workflow completed successfully in **Draft only** mode on 31 December 2026 (IST), saving a real draft that the owner reviewed and published. Public demo, local draft, and local activity data are not automatically copied into production.

| Area | Status | Notes and Verification Evidence |
| :--- | :--- | :--- |
| Public editorial frontend | Live | Homepage, paginated My Activity archive, article pages, AI disclosures, and SEO metadata. Homepage and archive returned HTTP 200 in production. |
| Cloudflare D1 schema | Production configured | Three migrations applied to the production database; local demonstration seeding is optional and separate. |
| Admin authentication | Live and verified | Unauthorized requests redirect to GitHub login; the owner successfully signed in to the production Content Studio. |
| Content Studio article management | Implemented and tested | Draft/edit/publish/unpublish/archive, validated source URLs, date sorting, clickable breadcrumbs and manual X/LinkedIn sharing. |
| My Activity | Implemented | Homepage shows two published verified GitHub updates; archive opens all updates, ten per page. |
| Free-tier editorial automation | First production run verified | GitHub Actions completed successfully and saved a draft; editorial publication remained under the owner’s control. |
| Local automation preview | Implemented and tested | A supervised real Workers AI local draft previously completed successfully. |
| Publication analytics | Implemented locally | Protected /admin/analytics dashboard with recorded page views, 7/30-day trends and popular articles. Apply additive migration 0004 before deploying. |
| Production deployment | Live | Cloudflare Workers Builds connected to GitHub; separate production OAuth and D1 bindings. |

---

## Recent Development Updates

- **31 December 2026:** Confirmed the first production AI-generated draft and successful manual publication.
- **Editorial focus:** AI, machine learning, software engineering, cybersecurity and cloud computing now take precedence over general telecom coverage in the local implementation.
- **Social sharing:** X captions now include the title and a length-limited summary; LinkedIn copies the full caption before opening the share composer and exposes a manual fallback only when clipboard access fails. Social previews prefer the article cover, otherwise the Orbyte logo card.
- These latest code improvements are prepared locally for review, commit, and deployment; the verified first successful production automation predates them.

## Key Features

### Public Publication

- **Server-rendered editorial UI**: Homepage featuring a hero intro, author sidebar with social links, two verified recent project updates and a separate activity archive, primary featured article, and up to 6 latest published news articles.
- **Structured article pages**: Supports 7 ordered prose sections (`introduction`, `backgroundContext`, `development`, `technicalExplanation`, `whyItMatters`, `indiaGlobalImpact`, `conclusion`), IST publication timestamps, reading-time calculation, cover attribution, AI-assisted disclosures, `Sources & References`, and up to 3 related articles.
- **Resilient D1 fallback**: When the `DB` binding is absent or tables are uninitialized, [src/lib/articles-repo.ts](src/lib/articles-repo.ts) falls back to the 7 demonstration dispatches in [src/data/articles.ts](src/data/articles.ts). Once D1 is initialized, public queries exclude drafts and archived articles.
- **Source-based visual policy**: Verified first-party PIB photos may be used with attribution. When no suitable image is available, real articles use a text-only layout instead of generic editorial illustrations.
- **My Activity**: Verified public GitHub-based posts appear separately at `/activity` with pagination. The homepage displays only the latest two.
- **Metadata & SEO**: Absolute canonical URLs and Open Graph / X summary-card metadata, using an article cover where available and a branded Orbyte logo preview otherwise, JSON-LD `Article` structured data, and `noindex` headers/meta on admin and 404 pages.

### Protected Content Studio (`/admin`)

- **Hardened single-admin access**: Middleware ([src/middleware.ts](src/middleware.ts)) intercepts `/admin*` and `/api/admin*`. Sign-in uses GitHub OAuth 2.0 with PKCE S256, signed short-lived state cookies, minimal OAuth scope (omitted), constant-time verification against immutable numeric `ADMIN_GITHUB_ID`, and Cloudflare Rate Limiting (`AUTH_RATE_LIMIT`, 10 requests per 60 seconds).
- **Hashed D1 sessions**: 256-bit random session tokens stored in `admin_sessions` strictly as domain-separated HMAC-SHA-256 hex digests (`1`-hour maximum TTL, `__Host-orbyte_session` on HTTPS, `orbyte_session` on local HTTP).
- **Strict origin & CSRF controls**: Canonical `APP_ORIGIN` enforcement, same-origin validation (`Origin` or `Sec-Fetch-Site: same-origin` + `Referer`) for `POST` mutations, `Cache-Control: private, no-store`, and `Referrer-Policy: same-origin` applied only to authenticated admin HTML documents.
- **Article lifecycle management**: Create drafts, edit existing posts while preserving immutable slugs, publish (requiring at least one body section and one HTTP/HTTPS source URL for non-demonstration articles), unpublish back to draft, or archive without hard deletion. Supports `news` and `github-update` article kinds, pagination (`25` per page), status filtering, and chronological IST sorting.
- **Manual social share composers**: Published articles render manual `Share to X`, `Share to LinkedIn` and `Share on WhatsApp` links when `APP_ORIGIN` is a valid public HTTPS domain. X uses a length-limited title and summary; LinkedIn copies the full caption (title, summary and URL) before opening the share composer, with a manual copy fallback if clipboard access is denied. Nothing posts automatically.

### Free-Tier Daily Editorial Automation

- **Fail-closed activation**: Database settings initialize to `'off'` (Paused), and [.github/workflows/orbyte-daily.yml](.github/workflows/orbyte-daily.yml) runs only on public repositories when both `ORBYTE_AUTOMATION_ENABLED` and `ORBYTE_AI_FREE_ONLY` variables are `'true'`.
- **Overnight editorial schedule**: First trigger at midnight IST, plus hourly fallback triggers through 7 AM IST; delayed starts are accepted before 10 AM IST.
- **Single daily attempt lock**: Enforces at most one run per IST calendar day (`day_ist` unique, plus a separate 9,000-neuron UTC ceiling), plus a cap of 2 `github-update` posts per IST week (preferred on Tuesdays and Fridays).
- **Allowlisted source collection**: Prioritizes AI, machine learning, software engineering, cybersecurity and cloud computing across official sources (PIB, GitHub Blog, Cloudflare Blog, Hugging Face Blog, Microsoft Developer Blogs, NASA and arXiv `cs.AI`, labeled as preprints). Indian sources break topic ties; broad telecom news is lower priority. Tuesday and Friday each prefer one consolidated digest of qualifying public commits across projects since the preceding update (fixed midnight IST cutoffs after the Jan 5 transition). Every included commit has its own verified reference; no overlapping reporting windows.
- **Bounded two-stage Workers AI pipeline**: Fixed to `@cf/google/gemma-4-26b-a4b-it`, capped at 2 calls and a conservative `900`-neuron per-attempt reservation. Each generated paragraph must cite an exact supporting excerpt present in the supplied source text, checked by both a second AI verification call and server-side validation before atomic D1 persistence.
- **Optional publication email**: When Resend credentials are configured, waits 5 minutes after a confirmed public publish before sending a single notification email (skipped for drafts and failures).

---

### On-demand drafts\n\nThe Automation panel supports Generate Tech Article and Generate Build Digest, separate from the scheduled publishing mode. Manual requests are always drafts and share a five-attempt daily cap (4,500 reserved neurons maximum per IST day; 9,000 maximum per UTC day) with scheduled runs, with a 10-minute cooldown between manual requests. Build digests use public metadata directly (zero AI calls); news retains bounded AI verification. See [automation setup](docs/automation.md#on-demand-generation-and-editorial-covers) for the additive migration and repository-scoped GitHub dispatch secret.\n\n## Technology Stack

| Layer | Technology | Details |
| :--- | :--- | :--- |
| Framework | Astro `^7.5.2` | Server output (`output: 'server'`), Astro sessions disabled (`session: false`) |
| Adapter & CLI | `@astrojs/cloudflare` `^15.0.0`, `cf` `^1.4.0` | Cloudflare Workers runtime (`nodejs_compat`, compatibility date `2026-12-17`) |
| Database | Cloudflare D1 (SQLite) | Managed locally via `cf d1` and Miniflare state under `.cloudflare/state/` |
| Language & Typing | TypeScript `^7.1.2` | Strict config extending `astro/tsconfigs/strict` |
| Styling & Assets | Custom CSS & SVG assets | CSS custom properties in [src/styles/global.css](src/styles/global.css); Newsreader, Inter, IBM Plex Mono fonts |
| Authentication | Web Crypto API + GitHub OAuth | PKCE S256, HMAC-SHA-256, `AUTH_RATE_LIMIT` binding |
| Automation | Python 3 (stdlib only) + GitHub Actions | [scripts/automation/daily.py](scripts/automation/daily.py), Cloudflare Workers AI REST API, optional Resend API |

---

## System Architecture

### Request and Pipeline Flow

```mermaid
flowchart TD
    Visitor["Reader Browser"] -->|"GET / or /articles/[slug]"| Worker["Cloudflare Worker (Astro 7 SSR)"]
    Admin["Admin Browser"] -->|"GET/POST /admin/* or /api/admin/*"| Middleware["Auth Middleware (src/middleware.ts)"]
    Middleware -->|"Validate Origin, CSRF, & D1 Session"| Worker
    Middleware -->|"/api/admin/auth/*"| GitHubOAuth["GitHub OAuth (PKCE S256)"]
    Worker -->|"Published reads & admin writes"| D1["Cloudflare D1 (SQLite)"]
    Worker -.->|"Fallback if DB uninitialized"| Static["Static Demo Data (src/data/articles.ts)"]
    GHA["GitHub Actions / daily.py"] -->|"1. Preflight & reserve (Bearer AUTOMATION_SECRET)"| AutoAPI["POST /api/automation/run"]
    AutoAPI -->|"Lock day_ist / check UTC budget & mode"| D1
    GHA -->|"2. Fetch allowlisted RSS / PIB / GitHub"| Sources["Public Sources"]
    GHA -->|"3. Generate & verify (max 2 calls / 900 neurons)"| WorkersAI["Cloudflare Workers AI"]
    GHA -->|"4. Complete or fail atomically"| AutoAPI
    GHA -.->|"5. Optional alert after publish"| Resend["Resend Email API"]
```

### Database Schema (`migrations/`)

1. **[migrations/0001_initial_schema.sql](migrations/0001_initial_schema.sql)**:
   - `articles`: Core editorial records (`id`, `slug`, `title`, `subtitle`, `excerpt`, `category_slug`, `category_name`, `region_focus`, `status`, `featured`, `cover_image`, `cover_alt`, `image_source_type`, `image_attribution`, `sections_json`, `ai_assisted`, `is_demonstration`, `published_at`, `updated_at`, `created_at`).
   - `article_sources`: Ordered references (`id`, `article_id` FK with `ON DELETE CASCADE`, `title`, `publisher`, `url`, `published_at`, `display_date`, `verified`, `sort_order`).
   - `admin_sessions`: Hashed session tokens (`id` storing 64-char HMAC hex digest, `admin_id`, `expires_at`, `created_at`, `user_agent`).
2. **[migrations/0002_article_kind.sql](migrations/0002_article_kind.sql)**:
   - Adds `article_kind` (`'news'` or `'github-update'`, default `'news'`) to `articles`.
3. **[migrations/0003_automation.sql](migrations/0003_automation.sql)**:
   - `automation_settings`: Singleton row (`id = 1`) storing `mode` (`'off'`, `'draft'`, `'publish'`), initialized to `'off'`.
   - `automation_runs`: Daily lock and audit log (`id`, unique `day_ist`, indexed `day_utc`, `week_ist`, `kind`, `mode`, `status`, `source_url`, `title_key`, `candidate_json`, `reserved_neurons`, `article_id`, `error_code`, `started_at`, `finished_at`).
4. **[migrations/0004_analytics.sql](migrations/0004_analytics.sql)**:
   - `analytics_daily`: Privacy-first aggregate page counts by IST date, including article views; no visitor identifiers, analytics cookies or raw event records.

---

## Project Directory Structure

```text
├── .github/
│   └── workflows/
│       └── orbyte-daily.yml         # Hourly scheduled & manual editorial workflow (opt-in)
├── docs/
│   └── automation.md                # Free-tier automation design, limits, and rollout guide
├── migrations/
│   ├── 0001_initial_schema.sql      # articles, article_sources, admin_sessions + indexes
│   ├── 0002_article_kind.sql        # article_kind ('news' | 'github-update') column
│   └── 0003_automation.sql          # automation_settings (default 'off') & automation_runs
├── public/
│   ├── images/articles/             # 7 editorial SVG cover illustrations
│   ├── apple-touch-icon.png
│   ├── favicon.ico
│   ├── favicon.svg
│   ├── icon-192.png
│   ├── icon-512.png
│   └── site.webmanifest
├── scripts/
│   ├── automation/
│   │   ├── daily.py                 # Stdlib-only automation runner (sources, Workers AI, API)
│   │   └── local_preview.py         # Localhost-only draft test helper
│   └── seed-local-d1.ts             # Idempotent local D1 seeder for demonstration articles
├── src/
│   ├── components/
│   │   ├── admin/                   # ArticleEditor.astro, ArticleSharing.astro
│   │   └── *.astro                  # Header, Hero, Sidebar, FeaturedArticle, ArticleGrid/Card, Footer, etc.
│   ├── data/
│   │   ├── articles.ts              # Article types, reading-time helper, 7 static demo articles
│   │   └── site.ts                  # Site metadata, 8 technology categories, social link config
│   ├── layouts/
│   │   ├── AdminLayout.astro        # Admin studio shell
│   │   └── BaseLayout.astro         # Public document shell, Open Graph, JSON-LD, fonts
│   ├── lib/
│   │   ├── admin/                   # Article CRUD/validation, share links, automation state/HTTP
│   │   ├── auth/                    # Web Crypto PKCE/HMAC, cookies, config, GitHub OAuth, sessions
│   │   ├── articles-repo.ts         # D1 article queries with static fallback
│   │   └── db.ts                    # cloudflare:workers D1 binding access
│   ├── pages/
│   │   ├── admin/                   # login, studio home, article list/new/edit, automation UI
│   │   ├── api/
│   │   │   ├── admin/auth/          # login.ts, callback.ts, logout.ts
│   │   │   └── automation/run.ts    # Bearer-protected automation state API
│   │   ├── articles/[slug].astro    # Public article detail SSR route
│   │   ├── 404.astro                # Not-found page
│   │   └── index.astro              # Public homepage SSR route
│   ├── styles/
│   │   └── global.css               # Editorial typography, palette, layout tokens
│   ├── env.d.ts                     # App.Locals typing for adminSession
│   └── middleware.ts                # Protects /admin* and /api/admin*
├── tests/
│   ├── admin-articles.test.mjs      # Article CRUD, sorting, validation, atomic batch tests
│   ├── admin-flow.test.mjs          # Auth middleware, OAuth callback, logout, CSRF tests
│   ├── admin-share.test.mjs         # X/LinkedIn composer link guard tests
│   ├── auth-security.test.mjs       # Crypto, cookies, config, OAuth state, session, GitHub tests
│   ├── automation.test.mjs          # Automation D1 locking, evidence gate, API auth tests
│   └── test_automation.py           # Python feed/PIB parsing, budget, mocked AI pipeline tests
├── .env.example                     # Template for local Worker variables and secrets
├── AGENTS.md                        # Local development and Astro documentation conventions
├── astro.config.mjs                 # Astro SSR & Cloudflare adapter configuration
├── cloudflare.config.ts             # Worker bindings, D1 ID, rate limiter, env loading rules
├── package.json                     # Dependencies and npm scripts
└── tsconfig.json                    # Strict TypeScript configuration
```

---

## Prerequisites

- **Node.js**: `>= 22.23.4` (required by `package.json` `engines.node`; verified with `v24.13.0`)
- **npm**: Included with Node.js (project uses `package-lock.json`)
- **Python 3**: Required only for running automation scripts and Python unit tests (stdlib only; verified with Python `3.12.10`)
- **GitHub OAuth App** *(optional, required to sign in to `/admin`)*: Configured with callback URL `<APP_ORIGIN>/api/admin/auth/callback`
- **Cloudflare Account** *(optional, required only for remote deployment or Workers AI testing)*

---

## Installation and Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Local Environment Variables

To use `/admin` locally, copy [.env.example](.env.example) to `.dev.vars` (gitignored):

```bash
cp .env.example .dev.vars
```

Populate `.dev.vars` with placeholder-free local values:

- Create a local-only GitHub OAuth App with Homepage URL `http://localhost:4321` and Authorization callback URL `http://localhost:4321/api/admin/auth/callback`.
- Set `ADMIN_GITHUB_ID` to your **immutable numeric GitHub account ID** (e.g., from `https://api.github.com/users/<username>`), not your username.
- Generate high-entropy Base64URL secrets (`>= 43` characters matching `[A-Za-z0-9_-]`) for `SESSION_SECRET` and `AUTOMATION_SECRET` using separate values:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

> **Note:** Public pages (`/` and `/articles/[slug]`) work without `.dev.vars` by falling back to static demonstration content.

### 3. Apply Local D1 Migrations and Optional Seed Data

Apply all three SQLite migrations (`0001`–`0003`) to the local Miniflare D1 database under `.cloudflare/state/`:

```bash
npm run db:migrate:local
```

Optionally seed the 7 demonstration articles into local D1:

```bash
npm run db:seed:local
```

> **Note:** `scripts/seed-local-d1.ts` upserts the demonstration records idempotently as `published` (`is_demonstration = 1`). Skip seeding if you want an empty local D1 database for testing real drafts/publications only.

---

## Environment Variables and Bindings

### Application Worker Bindings (`.dev.vars` / Cloudflare Worker)

Defined in [cloudflare.config.ts](cloudflare.config.ts) and templated in [.env.example](.env.example):

| Variable / Binding | Type | Required For | Example / Format |
| :--- | :--- | :--- | :--- |
| `GITHUB_CLIENT_ID` | Text binding | Admin OAuth login | `<your-github-oauth-client-id>` |
| `ADMIN_GITHUB_ID` | Text binding | Admin authorization | `<numeric-github-user-id>` (e.g., `12345678`) |
| `APP_ORIGIN` | Text binding | Canonical origin & callbacks | `http://localhost:4321` (local) or `https://<your-domain>` (prod) |
| `GITHUB_CLIENT_SECRET` | Secret binding | Admin OAuth token exchange | `<your-github-oauth-client-secret>` |
| `SESSION_SECRET` | Secret binding | OAuth state & session HMAC | `<43+-char-base64url-secret>` |
| `AUTOMATION_SECRET` | Secret binding | `/api/automation/run` bearer auth | `<separate-43+-char-base64url-secret>` |
| `CLOUDFLARE_D1_DATABASE_ID` | Optional env | Remote D1 override | Defaults locally to `00000000-0000-4000-8000-000000000001` |
| `DB` | D1 binding | Article, session, automation state | Configured automatically as `orbyte-db` in `cloudflare.config.ts` |
| `AUTH_RATE_LIMIT` | Rate Limit binding | Login & callback throttling | Limit `10` requests per `60`s (namespace `1001`) |

### GitHub Actions Automation Variables and Secrets

Used only by [.github/workflows/orbyte-daily.yml](.github/workflows/orbyte-daily.yml) when automation is explicitly enabled in a public repository (see [docs/automation.md](docs/automation.md)):

| Name | Kind | Purpose |
| :--- | :--- | :--- |
| `ORBYTE_AUTOMATION_ENABLED` | Repository Variable | Must equal `'true'` to run the workflow |
| `ORBYTE_AI_FREE_ONLY` | Repository Variable | Attestation variable; must equal `'true'` |
| `ORBYTE_PUBLIC_ORIGIN` | Repository Variable | Deployed HTTPS origin (localhost is rejected by `daily.py`) |
| `CF_AI_ACCOUNT_ID` | Repository Variable | 32-character hex Cloudflare account ID for Workers AI |
| `CF_AI_TOKEN` | Repository Secret | Account-scoped Workers AI API token |
| `ORBYTE_AUTOMATION_SECRET` | Repository Secret | Matches the Worker's `AUTOMATION_SECRET` |
| `RESEND_API_KEY` | Repository Secret (Optional) | Resend API key for post-publish alerts |
| `ORBYTE_EMAIL_FROM` | Repository Secret (Optional) | Verified sender address (or Resend onboarding sender) |
| `ORBYTE_EMAIL_TO` | Repository Secret (Optional) | Recipient address for publication alerts |

---

## Running the Project Locally

Start the Astro + Cloudflare Workers local development server:

```bash
npm run dev
```

Or run in background mode per [AGENTS.md](AGENTS.md):

```bash
npx astro dev --background
```

Manage a background dev server with `npx astro dev status`, `npx astro dev logs`, and `npx astro dev stop`.

Once running:

- Public publication: `http://localhost:4321/`
- Admin login / Content Studio: `http://localhost:4321/admin` (redirects to `/admin/login` when unauthenticated)

> **Important `astro preview` vs `astro dev` note:** Per [cloudflare.config.ts](cloudflare.config.ts), `astro preview` and `production` builds intentionally skip reading `.env*` and `.dev.vars*` files when resolving text bindings (`GITHUB_CLIENT_ID`, `ADMIN_GITHUB_ID`, `APP_ORIGIN`) so local configuration never leaks into `.cloudflare/output/v1/workers/default/worker.config.json`. Always use `astro dev` for `.dev.vars`-based local OAuth testing.

---

## Routes and API Reference

### Web Routes

| Route | Auth Required | Purpose |
| :--- | :--- | :--- |
| `/` | Public | Editorial homepage (featured article + up to 6 latest published articles) |
| `/activity` | Public | Published GitHub project updates, paginated ten per page |
| `/articles/[slug]` | Public | Article reader view with 7 sections, sources, reading time, and related articles |
| `/admin/login` | Public (noindex) | GitHub OAuth sign-in page |
| `/admin` | Admin Session | Content Studio dashboard (`/admin/articles`, `/admin/automation`, `/admin/analytics`) |
| `/admin/articles` | Admin Session | Paginated article index with status filter and chronological IST sorting |
| `/admin/articles/new` | Admin Session | Create and save draft or publish new article |
| `/admin/articles/[id]` | Admin Session | Edit, publish/unpublish, archive, and access manual social share links |
| `/admin/automation` | Admin Session | View neuron/run limits, switch mode (`off`/`draft`/`publish`), inspect run history |
| `/admin/analytics` | Admin Session | View recorded public page views, date trends and popular articles (7 or 30 days) |

### API Endpoints

| Endpoint | Method(s) | Auth Mechanism | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/admin/auth/login` | `GET` | Rate-limited (`AUTH_RATE_LIMIT`) | Generates PKCE S256 + signed OAuth state cookie and redirects to GitHub |
| `/api/admin/auth/callback` | `GET` | Signed state cookie + PKCE verifier | Verifies state, exchanges code in memory, checks `ADMIN_GITHUB_ID`, creates hashed D1 session |
| `/api/admin/auth/logout` | `POST` | Admin Session + same-origin check | Revokes current session hash in D1 and clears session cookie |
| `/api/automation/run` | `POST` | `Authorization: Bearer <AUTOMATION_SECRET>` | Handles `{ action: "reserve", candidates }`, `{ action: "complete", id, article }`, and `{ action: "fail", id, reason }` (`application/json`, max 100 KB) |

---

## Testing and Validation

All automated tests run locally without live GitHub OAuth, Workers AI, or Resend accounts by using mocked HTTP/AI responses and isolated in-memory SQLite (`node:sqlite`).

### Available Verification Commands

| Command | Purpose | Latest Verified Result |
| :--- | :--- | :--- |
| `node --test tests/*.test.mjs` | Run crypto, cookie, OAuth, admin flow, article CRUD, sharing, and automation JS tests | 29 passed, 0 failed across 5 test files |
| `python -B -m unittest discover -s tests -p test_automation.py -v` | Run Python feed/PIB parsing, budget, schedule, and mocked pipeline tests | 10 passed (`OK`) |
| `npm run cf:types` | Regenerate `.cloudflare/types/index.d.ts` from `cloudflare.config.ts` | Exited 0 |
| `npx --no-install tsc --noEmit` | Run strict TypeScript typechecking | Exited 0 (no errors) |
| `npm run build` | Build production SSR bundle into `.cloudflare/output/v1/` | Completed locally and in Cloudflare Workers Builds |

> **Restricted/Sandboxed Environment Note:** Running `npm run build` inside an environment without write permission to the user Astro telemetry config directory (`AppData\Roaming\astro\Config` on Windows) fails with `EPERM` during telemetry initialization. Setting `ASTRO_TELEMETRY_DISABLED=1` allows the build to complete cleanly.

---

## Deployment

Production is hosted on Cloudflare Workers with a separate production D1 database. The GitHub repository is connected via Workers Builds; code pushes to the production branch trigger deployment, while published content is stored in D1 without daily Git commits or redeployment.

- **Public site:** [Orbyte](https://orbyte.debajyoti-475.workers.dev/)
- **Build command:** `npx cf build`
- **Deploy command:** `npx cf deploy --prebuilt` (the initial configuration reconciliation used the documented `--force` flag; remove it after reconciliation).
- **Production branch:** `main`; public version-preview URLs are disabled.
- **Production D1:** apply migrations `0001`–`0003` and set `CLOUDFLARE_D1_DATABASE_ID` as a build variable.
- **Production OAuth:** create a separate GitHub OAuth app using `<APP_ORIGIN>/api/admin/auth/callback`; set the three text bindings in the build environment and configure the three required secrets as runtime secrets. Keep production and local credentials separate.

The production admin login has been verified. Follow the supervised rollout checklist in [docs/automation.md](docs/automation.md): verify the first real production draft, review its sources and output, then explicitly choose whether to enable auto-publish. The GitHub Actions workflow starts only when the required free-tier settings and secrets are configured. No credentials or secret values belong in this repository.

---

## Known Limitations and Roadmap

### Known Limitations

- **Category navigation**: Category links in [src/data/site.ts](src/data/site.ts) point to homepage anchors (`/#latest-articles`, `/#featured-article`) rather than dedicated category filter pages (`/categories/[slug]`).
- **Search and public pagination**: The separate activity archive is paginated; general news search, tag pages and homepage news pagination remain unimplemented.
- **Source verification**: The Content Studio validates that source URLs use `http://` or `https://`, but does not fetch or verify external links automatically (`article_sources.verified` remains `0` for manual entries).
- **Localhost restrictions**: Manual social sharing (`Share to X` / `Share to LinkedIn`) and the scheduled `daily.py` automation intentionally refuse `localhost` and non-HTTPS origins.
- **Single-admin design**: Authorization supports a single `ADMIN_GITHUB_ID` rather than multi-user roles.
- **Static fallback naming legacy**: Some demonstration copy in [src/data/articles.ts](src/data/articles.ts) and a comment in [migrations/0001_initial_schema.sql](migrations/0001_initial_schema.sql) still reference the pre-rebrand name *Das Tech Notes*, and `demo-004` uses legacy slug `software-development` (mapped automatically to `software-engineering` when edited in Content Studio).

### Planned / Unimplemented

- **Analytics limitations:** [Privacy-first analytics](docs/analytics.md) records approximate page views, not unique people or sessions, and requires migration 0004 plus deployment. Traffic before activation is not backfilled.
- **Supervised automation rollout**: Production is deployed and OAuth verified; first production AI draft validation, auto-publish approval and optional email notifications remain pending.

---

## License and Maintainer

- **Author & Editor**: Debajyoti Das ([CoderDebajyoti](https://github.com/CoderDebajyoti))
- **License**: No `LICENSE` file is currently present in this repository. Usage and redistribution terms are therefore unspecified until a license is added.
