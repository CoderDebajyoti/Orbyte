# Orbyte free daily editorial automation

## Status and safety gates

This is a local implementation prepared for review, **not an activated scheduler or deployment**. The database starts in **Paused** mode. The GitHub Actions job cannot run unless the repository is public and both opt-in variables are explicitly `true`. The producer uses a separate high-entropy automation secret, not an administrator session or either GitHub OAuth credential.

- One automated article attempt per IST calendar day, even if the workflow is manually rerun or two jobs race. A failed attempt is not retried that day.
- The workflow checks the dashboard mode and daily lock **before** fetching sources or calling AI. It checks again before reserving the run. D1 records the reservation, source, status and result. The save and completion update are atomic.
- The first scheduled GitHub Actions trigger is 12:00 AM IST, with hourly fallback triggers through 7:00 AM IST. Queue-delayed starts are accepted until 10:00 AM IST. The IST daily lock prevents a second scheduled attempt on the same local date; a separate UTC quota ceiling protects account usage; reserved attempts are not retried. Tuesday and Friday prefer one consolidated, project-grouped digest of meaningful public commits from CoderDebajyoti; otherwise the slot is tech news. Fixed half-open IST windows (midnight cutoff, with Jan 1 02:30 retained for the Jan 5 transition): Friday to Tuesday and Tuesday to Friday, with no overlap. Every qualifying commit is preserved in the digest and its verified references. Collection errors or more than 40 qualifying commits fail closed instead of publishing a misleading partial update. Up to two commit updates per week, never fabricate one merely to fill a quota.
- Source priority: AI and machine learning first, followed by software engineering, cybersecurity and cloud computing; adjacent technical topics and broad telecom coverage rank lower. Indian government releases break topic ties. Official RSS sources include GitHub, Cloudflare, Hugging Face, Microsoft and NASA; arXiv research preprints are labeled explicitly. Public commit updates retain their Tuesday/Friday priority. Only public, allowlisted HTTPS source links and recent first-party evidence are admitted. Never-published or archived material is not reused as automatic content without the deduplication check. No source / no supported claim / duplicate / quota error = skip.
- Model is fixed to Cloudflare Workers AI `@cf/google/gemma-4-26b-a4b-it`. The first request writes a strictly evidence-grounded article and the second independently checks all claims against the supplied evidence. Both have bounded UTF-8 input and output; no tool calls or paid fallback. Exact supporting snippets are required but not displayed publicly. AI-assisted disclaimer and original source references are mandatory. This is an automated factual screening process, not a guarantee of truth. Start in Draft only and manually review multiple real examples before auto-publish.
- Orbyte reserves at most 900 neurons per news attempt and 4,500 across each IST calendar day, with an additional 9,000 ceiling across each UTC quota day. An upper-bound estimate (rounded upward and doubled for safety) is checked before each of at most two calls, with usage checked after each response. The provider's own free allocation is shared account-wide; other apps may consume it. Keep the Cloudflare account on Workers Free, do not upgrade/enable prepaid credits, and stop on 403/429 or quota errors. No AI service is called during tests.
- Email: if the optional free Resend sending credentials are configured, a single alert is attempted five minutes after a confirmed public publish; no email is sent for drafts or failures. Delivery can fail independently of publication. No secrets or personal email are stored in this repository.
- Manual sharing remains separate; no automatic post to X or LinkedIn.

## Local checks

```powershell
npm run db:migrate:local
node --test tests/*.test.mjs
python -B -m unittest discover -s tests -p test_automation.py -v
npm run cf:types
npx --no-install tsc --noEmit
npm run build
npm run dev -- --background
```

Sign in at `http://localhost:4321/admin` and open **Manage automation**. Review the limits and run history. No Cloudflare AI account, secret or deployed service is needed to run the tests; no public posting occurs. Localhost is deliberately rejected by the live scheduled producer. Apply migration 0003 locally only; do not seed or reset existing articles.

## Deployment and supervised activation (not yet performed)

1. Deploy Orbyte to Cloudflare Workers **Free** with the real HTTPS origin, configure a production D1 database, apply migrations 0001–0003 to that database, and configure a separate production GitHub OAuth App. Confirm public article URLs, secure admin login/logout and live link previews.
2. Generate a separate random 32-byte Base64URL secret locally. Set the same value as Cloudflare Worker's secret `AUTOMATION_SECRET` and the GitHub repository Actions secret `ORBYTE_AUTOMATION_SECRET`. Do not paste it into chat, commit it, or reuse OAuth/session secrets. Configure the Cloudflare Worker with the normal D1 and app bindings; the automated API is fail-closed without its own secret.
3. On Workers Free, create an account-scoped **Workers AI** API token according to the [Workers AI REST guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/), with no unrelated permissions. In repository Settings → Secrets and variables → Actions, add:
   - **Secrets:** `CF_AI_TOKEN`, `ORBYTE_AUTOMATION_SECRET`.
   - **Variables:** `CF_AI_ACCOUNT_ID` (account ID), `ORBYTE_PUBLIC_ORIGIN` (the deployed HTTPS origin). Set `ORBYTE_AI_FREE_ONLY=true` only after confirming Workers Free with no paid AI credits. Leave `ORBYTE_AUTOMATION_ENABLED` unset until ready to test.
   - Optional email-only secrets: `RESEND_API_KEY` (sending access, Free plan), `ORBYTE_EMAIL_FROM`, `ORBYTE_EMAIL_TO` (your own address). Resend's `onboarding@resend.dev` sender works only for the Resend account email; otherwise verify a sender domain. No paid plan is required for a single email per day, subject to provider terms and quotas. Configure this independently; no email secret is required for content generation.
4. Open the deployed dashboard, select **Draft only**, and save. Explicitly set `ORBYTE_AUTOMATION_ENABLED=true`. Manually dispatch the workflow once, inspect the run and the new private draft, compare all facts to the actual source, verify quota usage in Workers AI, and confirm the daily lock on a rerun. Check the next scheduled run. Do not publish a draft solely to prove the workflow works.
5. When satisfied and only with your approval, select **Auto-publish**. To pause immediately, set **Paused** in the dashboard and/or remove the workflow enable variable. No scheduled job should consume AI after pause; an already-in-flight AI request may finish, but it cannot publish when paused.
6. After a real successful publish, confirm the email alert if configured and the public article link. No push, deployment, paid resource, or live credential setup was performed during local implementation.

## Current free-tier references

- [Cloudflare Workers AI pricing and daily quota](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [Gemma model reference](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)
- [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [GitHub Actions standard runner billing](https://docs.github.com/en/actions/concepts/billing-and-usage) and [schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Public standard runners are free, but schedules may be delayed/dropped and inactive public repositories' schedules can be disabled after 60 days.
- [PIB official RSS](https://www.pib.gov.in/ViewRss.aspx?lang=1&reg=1) and [PIB current press releases](https://www.pib.gov.in/AllReleasem.aspx?lang=1&reg=1)
- [Resend free quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits) and [sender-domain note](https://resend.com/docs/guides/neon-integration)

No free plan is guaranteed indefinitely. Recheck provider pricing and available model before activation and periodically thereafter.

## Covers and My Activity

Automated tech news and build digests prioritize genuine photographs. First use a verified, attributed photograph in the original PIB release where available (PIB's copyright policy excludes third-party material). Otherwise search Wikimedia Commons for specific source/project technologies and relevant broader subject photographs; if its search index is busy or returns nothing, try relevant Commons categories. Only JPEGs with photographic indicators, clear CC BY/CC BY-SA/CC0 licensing, photographer attribution, source and license links, allowed image origins and verified bytes are eligible. Reference photographs are explicitly labeled; they do not assert they depict the reported event or the author's work. Search and category lookups are bounded, use no AI calls or paid keys, and happen before the draft is saved. If no eligible photo is found, save without a cover; never automatically generate an illustration. Existing articles and the manual editor remain unchanged. The public My Activity section displays only verified published GitHub updates.

- Build notes use qualifying public code commits as their primary source. A newly documented public deployment URL from a nearby README change can supplement that evidence; README-only changes never generate standalone activity. A documented URL is not independent proof of a successful deployment.\n
- The current 21 August 2026 BRICS Communications Ministers Meeting preview uses an exact, unmodified, locally hosted PIB photograph to avoid external image-fetch failures. Source: https://www.pib.gov.in/PressReleasePage.aspx?PRID=2302144&lang=1&reg=1 ; photo credit: Press Information Bureau, Ministry of Communications, Government of India. Original: https://static.pib.gov.in/WriteReadData/userfiles/image/image003UY3B.jpg . The original article cover and attribution remain unchanged.

- Automatic source cover caching uses existing migration `0005_social_covers.sql`: up to 450 KB from verified PIB or Wikimedia Commons sources, cached in D1 after the article save. The same-origin route serves the cached cover and can fetch only the allowlisted original image hosts. The branded social fallback is used if the image cannot be served. No new schema, AI request, daily code commit, or paid service is required for this cover change.

## On-demand generation and editorial covers

Content Studio > Automation now has two explicit draft-only controls. **Generate Tech Article** uses the selected category (or editorial priority) and the existing two-call verified AI pipeline. **Generate Build Digest** renders verified public commit titles grouped by repository, with one source reference per commit; this factual Orbyte-generated format makes zero AI requests. On Tuesday or Friday it uses the same fixed midnight IST reporting window as scheduled generation; on other days the manual digest uses the last four days. No manual request can auto-publish, even in Auto-publish mode. Paused stops scheduled runs.

All queued, failed, and completed attempts count toward at most five total (scheduled plus manual) per IST day, with up to 900 conservative reserved neurons per news request, a combined ceiling of 4,500 reserved neurons per IST day, and a separate 9,000 reserved-neuron UTC ceiling; manual commit digests reserve zero. Migration 0007 preserves existing runs and changes the scheduled lock to one per IST day; apply it before deploying the updated Worker. No paid fallback, retry, or automatic billing upgrade. Provider account-wide quota remains authoritative. One manual request can be queued/collecting/reserved at a time, and another cannot be requested until 10 minutes after the last manual request, including failed attempts. Expired or duplicate requests fail closed. The UI shows the request state and a link to the resulting draft.

Production activation (owner review required):
1. Apply additive D1 migration 0006_manual_generation.sql to the correct production database before deploying the new server. Never use production credentials for local testing.
2. Push/deploy the reviewed code and updated workflow. Preserve the existing ORBYTE_AUTOMATION_ENABLED and ORBYTE_AI_FREE_ONLY workflow variables.
3. Use GitHub Settings > Developer settings > Personal access tokens > Fine-grained tokens. Select ONLY CoderDebajyoti/Orbyte, with repository Actions permission Read and write and a reasonable expiration. Add it directly as a Cloudflare Worker secret named GITHUB_DISPATCH_TOKEN. Do not put the token in chat, source files, OAuth config or public environment variables. API details: https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event.
4. Alternatively, use Actions > Orbyte daily editorial automation > Run workflow > generate_kind = github-update or news; this creates a real manual draft and does not require a dispatch PAT. The same five-attempt IST cap and 10-minute manual cooldown apply. Refresh production Automation. The two buttons are disabled when no token is configured or on localhost. Click once to queue; review status after GitHub Actions starts and saves a draft. No guaranteed immediate start due to GitHub runner scheduling. Manual requests are separate from the existing scheduling mode.

Local engine acceptance (January 1, 2027): the commit digest collected 21 public commits across four repositories and saved the draft with zero AI calls/neurons. The automated cover policy is now source photographs only, including scheduled and manual digests; the existing manual generated-cover option and previously stored covers are preserved.

### Category-specific source coverage

The editorial collector uses 29 explicitly allowlisted public feeds plus the official PIB listing fallback. These include UK NCSC, NIST, Cisco Talos, Mozilla and Google Security plus arXiv cs.CR; arXiv AI/LG/SE/RO/DC/AR; Python Software Foundation, AWS, Kubernetes, CNCF, NVIDIA, ESA, MIT News and Y Combinator. CISA advisories RSS is best-effort and can return 403; it is not required for security coverage. Dedicated topic feeds are searched for the selected manual category alongside general news feeds. Hybrid topics are matched against the selected category before filtering instead of being rejected merely because another topic keyword ranked first. Automatic collection is bounded to four concurrent feed requests and ten seconds per feed; exact source URL deduplication, 72-hour freshness, approved host validation, evidence requirements and AI verification are unchanged. No fresh qualifying source is a valid safe stop, even with the larger catalog. Logs show aggregate fetch coverage and fixed verification rejection reasons without dumping model output or secrets.


### Article verification and topic diversity

The generator selects numbered, exact source passages rather than attempting to reproduce evidence verbatim. The job resolves IDs back to source text, validates structure and attribution, and still requires independent factual approval before saving. Invalid IDs or a rejected audit fail closed; no extra AI call is made. A news source rejected by verification is skipped for 24 hours in both scheduled and manual selection. During the previous 72 hours, existing non-demo news headlines and original source titles are compared for substantial topic overlap. Exact source/title deduplication, freshness, draft-only manual behavior, cooldown and quota limits are unchanged.

The admin countdown reads the actual combined scheduled/manual quota from D1. When exhausted it shows the next IST midnight (or later applicable UTC quota reset) and rechecks server state before enabling requests. The ordinary ten-minute manual cooldown still applies.
