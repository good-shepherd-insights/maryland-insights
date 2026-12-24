# Lookups: which provider does what

Maryland Insights, updated 2026-11-30.

## The rule

Every provider stays in the stack and is used for **what it does best**. Overlap is not a reason to drop one, and staying inside free tiers is not the goal. Lead forms bring people to the site, so their lookups must be accurate first; basic page reads should go to the cheapest provider that does them well.

## Providers

| Provider | Best at | Role on marylandinsights.com | Price (per 1,000) | Free allowance | Evidence | Key |
|---|---|---|---|---|---|---|
| **Our own fetch** (`/api/business-site`) | Reading a site's raw HTML, including hidden structured business data (JSON-LD: exact name, address, phone, logo) | First read of any business website (Local News Planner, site reader) | $0 | Unlimited | Our own tests | none |
| **Keenable** | Web search quality and speed; reads up to 20 pages per call; named-field extraction at no extra charge | Main web search and main page reader after our own fetch | $4 after the free allowance | 100,000 requests/month | Independent: tied first, fastest (Artificial Analysis Search Index, data 2026-11-19) | `KEENABLE_API_KEY` |
| **Parallel** | **Places**: local businesses by ZIP/address/lat-long (address, phone, hours, website). **FindAll**: every business matching criteria. **Monitor**: watch pages for changes. Top-scoring search | Competitors per ZIP (housing data, visibility audit); keeping the verified news-outlet contacts current; prospect lists | Search/Extract/Places $1 fast, $5 advanced; FindAll $0.25/run + $0.03/match | $5 credit/month (card on file) | Search independent (Artificial Analysis 83, tied first); Places/FindAll/Monitor vendor claims, untested | `PARALLEL_API_KEY` |
| **Exa** | Meaning-based search with company and people categories; finding the right company and its official site from a name; Websets (company lists) | Finding a business's website from its name (lead form, tools); prospect lists | Search $4-7; page read $1 | $10 credit/month, no card | Independent: 79-80 (Artificial Analysis) | `EXA_API_KEY` |
| **TinyFish** | Reading pages that need a full browser; an **agent** that clicks, fills forms and navigates; Monitor | Script-heavy sites; multi-step pages a plain read can't reach | Fetch free; Agent $0.016 per step | Fetch 1,000 URLs/day | Vendor claims only | `TINYFISH_API_KEY` |
| **Tavily** | **Map/Crawl**: list every page on a site | Finding a business's service-area and contact pages (visibility audit, page planner) | Search $8-16; page read $1.60 | 1,000 credits/month, no card | Search scored lowest (AIMultiple; Parallel is a paying subscriber there) | `TAVILY_API_KEY` |
| **Firecrawl** | **Branding**: a site's logo, colors and fonts; screenshots | Logos and brand details for reports and tool cards | $0.99 per page on the $99 plan | 1,000 credits/month | Weakest on protected sites (Proxyway, Dec 2025) | `FIRECRAWL_API_KEY` |
| **Olostep** | **AI-answer checks**: runs a question on ChatGPT (5 credits), Perplexity, Google AI Overview, Google AI Mode, Gemini, Copilot (3 credits each) and returns the answer and its cited sources as data; Google Maps parser | GEO / AI-visibility checks, alongside Cloro, each on the engines it does best | Standard ($99): about $2.50 per 1,000 ChatGPT checks, $1.50 others; Starter ($8): about $8 and $4.80 (Starter pricing pages disagree, $1.60 vs $1.80 per 1,000 credits) | 500-request one-time trial | Vendor; geo-targeting by country only (no state/town); automated access to AI sites may conflict with their terms (Google terms effective 2026-07-30) | `OLOSTEP_API_KEY` |
| **Context.dev** (in use) | Hardest-to-read sites (full browser, proxies); Logo Link; brand and company data | Last-resort reader for blocked sites; logos | $0.38-$2.00 per scrape by plan; JSON extract 5x | 1,000 credits/month; Logo Link 10,000 once | Its own benchmark: 94.4% page access | `CONTEXT_DEV_API_KEY` (Vercel) |
| **Google Places** (in use) | The only source of Google's own data: Place ID, review count, rating, Maps rank | Lead form business search; Maps rank checks | Per Google's pricing | n/a | Authoritative | `GOOGLE_PLACES_API_KEY` (Vercel) |
| **Cloro** (in use) | AI-answer visibility | GEO check | **Not yet researched** | n/a | n/a | `CLORO_API_KEY` (Vercel) |
| Microlink, Logo.dev (in use) | Logos | Business logos | n/a | n/a | n/a | Vercel / public token |

Researched and not used: SpecStream (overlaps, weeks old), Valyu (licensed academic/financial data we don't need), MrScraper (unpredictable token billing), CreatorAudit (Instagram/TikTok only; likely creatoraudit.com, unconfirmed), M4G1C M4NT4 (no server API; our own fetch reads social links).

## What's wired up today (2026-11-30)

| Provider | Status | Where in the code |
|---|---|---|
| Google Places | Live | `src/pages/api/business-lookup.ts` (business search), `business-logo.ts` (logos), `tool-scan.ts` (Maps rank checks) |
| Context.dev | Live | `src/pages/api/geo-check.ts`, `src/lib/siteReader.ts` |
| Cloro | Live | `src/pages/api/geo-check.ts` |
| Microlink | Live | `src/pages/api/business-logo.ts` |
| Logo.dev | Live | `src/components/CompanyLogo.astro` |
| Our own fetch | Built on branch `feat/pr-tool-rebuild` only, not live | `src/pages/api/business-site.ts`, `src/lib/tools/local-pr-angles/site.ts` (Local News Planner) |
| Google Places (more fields) | Built on branch `feat/pr-tool-rebuild` only, not live: the Local SEO / GBP Audit's (/tools/local-seo-gbp-audit, which merged the Google Profile Audit and the Local SEO Audit) Place Details call also asks for `location` and `pureServiceAreaBusiness` (same Enterprise SKU, no extra cost), and the listing lookup returns the listing's ZIP Code, county and map point so the audit fills in the ZIP Codes near it | `src/lib/tools/scan.ts`, `src/pages/api/business-lookup.ts`, `src/lib/tools/home-area.ts` |
| Google Place Photos (New) | Built on branch `feat/pr-tool-rebuild` only, not live: up to 4 listing photos on the Local SEO / GBP Audit's drawn listing, through `/api/place-photos` (key stays on the server, `skipHttpRedirect=true`), with each photo's required author attribution shown with it. Nothing is cached | `src/lib/tools/place-photos.ts`, `src/pages/api/place-photos.ts` |
| Census TIGERweb, GeoNames | Static data, not live calls: ZIP Code and county shapes for the audit's map, and postal town names for its town pages. Built by `scripts/tool-data/zip-shapes.py` | `public/tools/geo/<county>.json`, `src/data/tools/zip-names.json` |
| Keenable | Fact check of AI SEO Crew's articles | `src/lib/aiSeoCrew/services.ts` (docs/AI-SEO-CREW.md) |
| TinyFish, Exa, Tavily, Parallel, Firecrawl | **Not wired up.** Keys are in `.env` only; no code calls them yet | none |

Update this table whenever a provider is wired in or removed.

## Google Places content: no caching, Google Maps attribution

Owner decision (2026-12-01), following Google's "Policies and attributions for Places API": "You must not pre-fetch, cache, or store Places API content beyond the allowed exceptions, although the place_id is exempt from caching restrictions", and for photos: "You cannot cache a photo name."

- Every answer built from Places data (`/api/tool-scan`, `/api/place-photos`, `/api/business-lookup`) is sent with `Cache-Control: no-store`, and nothing from Places is kept in memory. Only place ids may be kept.
- Wherever Places content shows without a Google Map (our rank map is not one), the official Google Maps logo is shown at the top or bottom of that content, in the same container: `src/layouts/components/tools/shared/GoogleMapsAttribution.astro` (official file `public/tools/google-maps-logo.svg`, dark gray for plain light backgrounds, 18px tall, 10px clear space left, right and top, 5px below, alt "Google Maps", `translate="no"`). Photo author attributions show next to the photos.

## Website reading order

1. Our own fetch (structured data).
2. Keenable (main reader, named fields).
3. TinyFish (pages that need a browser).
4. Exa, Parallel or Tavily as the page calls for.
5. Context.dev (blocked or hardest sites).

## Keys

- Local development: the repo's `.env` (gitignored; never commit). Variable names: `KEENABLE_API_KEY`, `TINYFISH_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY`, `PARALLEL_API_KEY`, `FIRECRAWL_API_KEY`, `OLOSTEP_API_KEY`; existing ones (`GOOGLE_PLACES_API_KEY`, `CONTEXT_DEV_API_KEY`, `CLORO_API_KEY`, `MICROLINK_API_KEY`) live in Vercel.
- The seven new keys were each tested on 2026-11-30 with one page read. They are not in Vercel yet; adding them to production needs the owner's OK.
- Never print, log or commit a key.

## Open work

- Research Cloro's engines, data and price, then assign each AI-answer check to Cloro or Olostep by strength.
- Test each untested strength in its role: Parallel Places on about 50 known Maryland businesses; Firecrawl branding for logos; TinyFish agent on a multi-step page; Tavily Map on a business site; Olostep vs Cloro on the same questions.
- Build the reading order and per-feature routing into the site, logging which provider answered each lookup.

## Sources

The research behind every figure (pricing pages, benchmarks, docs, each with its URL and date) is kept with the project's research notes, "Web data tools cost comparison" (2026-11-30).
