# Privacy-first Content Studio analytics

The protected `/admin/analytics` dashboard reports real recorded page views, daily IST trends (7 or 30 days), and top articles from the existing D1 database. No external analytics account, paid service, API token, new database, or cookie is needed. Analytics works after additive migration `0004_analytics.sql` has been applied.

## Setup

- Development: apply D1 migrations **locally** against the same database ID as the Astro dev server (the default local ID is in `package.json`: `npm run db:migrate:local`). Restart the development server if needed.
- Production: review the changes, then apply `0004_analytics.sql` using your existing authorized Cloudflare D1 migration process before deploying. Never use a local database ID for production. Do not alter production until explicitly approved.
- Existing page content and admin logins remain available if analytics is unavailable. The dashboard shows an unavailable state instead of made-up zeros if the database or analytics table cannot be read.

## What is measured

One aggregate count for a qualifying successful browser navigation to the homepage, activity archive, or published non-demonstration article. Uses a server-side allowlist and navigation headers. Best effort excludes known bots, logged-in administrators, prefetches, non-HTML responses, DNT/GPC opt-outs, and requests without navigation headers. Queries are not stored. Reloads can count more than once, sophisticated bots may pass the filters, and cached navigation can be missed. Counts are **approximate page views, not unique visitors, sessions, visits, or human counts**. There is no historical backfill.

No new cookies, user IDs, raw IP addresses, user agents, references to admin sessions, referrer URLs, query strings or per-visit logs are stored in analytics. A daily aggregate row contains date, aggregate page totals, and counts keyed only by existing published article slugs. One atomic D1 update per counted navigation; a cap of 5,000 recorded views per IST day bounds analytics writes (not all traffic or D1 read usage). At the cap the dashboard reports lower bounds. There is no public analytics ingestion route. Standard Cloudflare limits and other application DB activity still apply; never enable paid billing for this feature without review.
