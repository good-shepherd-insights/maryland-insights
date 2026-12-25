# Analytics, consent and error tracking (PostHog)

Every piece follows PostHog's current docs; each file names the page it follows. The plan and research
behind it: `mi-research/reports/PostHog setup for Astro site.md`.

## The rule

Pages, tools and components never import or call PostHog. They use:

- **Markup:** `data-track="<event>"` plus `data-track-<prop>="<value>"` on a link or button sends the event on
  click; `data-track-view="<event>"` sends it once when the element first becomes visible.
- **Browser code:** `track`, `captureError`, `identify`, `setConsent`, `getConsent` from `@/lib/analytics`.
- **Server code:** `trackServer`, `captureServerError` from `@/lib/analytics/server` (the middleware already
  records every API route; most code needs nothing).

Only three files touch PostHog: `src/components/tracking/PostHogTracker.astro` (the official snippet),
`src/lib/analytics/adapters/posthog.client.ts` and `src/lib/analytics/adapters/posthog.server.ts`.
`tests/tools/analytics/guard.tools.ts` fails the tests if any other file imports `posthog-js`/`posthog-node`
or uses `window.posthog`, or if markup names an event that isn't in the catalog. (The repo has no ESLint
setup for TypeScript or Astro files, so the ban is a test rather than a lint rule.)

## How it fits together

| Part | File | Follows |
|---|---|---|
| Load PostHog (snippet, ClientRouter guard, `history_change` pageviews) | `components/tracking/PostHogTracker.astro` | [Astro guide](https://posthog.com/docs/libraries/astro) |
| Init options (`defaults`, `ui_host`, `person_profiles`, `before_send`, `custom_blocked_useragents`) | same | [JS config](https://posthog.com/docs/libraries/js/config), [JS usage](https://posthog.com/docs/libraries/js/usage) |
| Consent: `cookieless_mode: 'on_reject'`, `opt_in_capturing` / `opt_out_capturing`, `get_explicit_consent_status`, consent cookie shared with the subdomain | `PostHogTracker.astro`, `adapters/posthog.client.ts`, `components/ConsentBanner.astro` | [Controlling data collection](https://posthog.com/docs/privacy/data-collection) |
| Replay off until opt-in, then `startSessionRecording()` / `stopSessionRecording()` | `lib/analytics/index.ts`, adapter | [Control which sessions you record](https://posthog.com/docs/session-replay/how-to-control-which-sessions-you-record) |
| Replay masking (`maskAllInputs`, `maskTextSelector: "*"`) | `PostHogTracker.astro` | [Session replay privacy](https://posthog.com/docs/session-replay/privacy) |
| No request/response bodies or headers in replay (`recordBody: false`, `recordHeaders: false`) | same | [Network recording](https://posthog.com/docs/session-replay/network-recording) |
| Browser errors (`capture_exceptions: true`) | same | [Web error tracking](https://posthog.com/docs/error-tracking/installation/web) |
| Link API requests to the visitor (`tracing_headers`, set only after Accept) | adapter `linkServerRequests` | [JS config: tracing headers](https://posthog.com/docs/libraries/js/config#tracing-headers) |
| Server client: module scope, `waitUntil`, `withContext`, `captureException(error, { properties })`, `identify` with `$anon_distinct_id`, `beforeSend` | `adapters/posthog.server.ts`, `lib/analytics/server.ts` | [Node SDK](https://posthog.com/docs/libraries/node) |
| API outcomes and errors from middleware | `lib/analytics/api-outcomes.ts`, `src/middleware.ts` | [Astro guide: errors in middleware](https://posthog.com/docs/libraries/astro) |
| Source maps (only when the build has the keys) | `astro.config.mjs` | [Upload source maps for Vite](https://posthog.com/docs/error-tracking/upload-source-maps/vite) |
| Proxy `server.marylandinsights.com` (Cloudflare) | outside this repo | [Cloudflare proxy](https://posthog.com/docs/advanced/proxy/cloudflare) |

**When PostHog loads.** Only when `PUBLIC_POSTHOG_KEY` is set and the build is Vercel **Production** (or a
local build with a dev key). Preview deployments and keyless builds render no snippet and download nothing.
Locally without a key, the module logs what it would send to the console, and the banner can be tried.

**Consent.** Until the visitor answers, nothing is sent or stored. **Accept:** cookies, events, replay on
allowed pages, and API requests carry the visitor's IDs so server events join their person. **Decline**
(or a browser sending Global Privacy Control): only anonymous counts with nothing stored on the device;
no replay, no identify, server events personless. The footer's "Privacy choices" reopens the banner.

**Replay never runs** on `/contact`, `/tools/*`, `/get-started`, `/start-for-free`, `/enterprise-support`,
or any page with a form in its main content, even after Accept (`replayAllowed` in `privacy.ts`). All text
and inputs are masked, and request bodies and headers are never read.

**Identify.** After a successful `/api/lead`, `/api/contact` or `/api/newsletter` post from a visitor who
accepted, the server makes them a person under their email (lowercased, trimmed) and merges their earlier
anonymous events. No form, route or CRM code was changed for this.

## Tracking plan

Source of truth: `src/lib/analytics/events.ts`. Names follow PostHog's
[best practices](https://posthog.com/docs/product-analytics/best-practices): lowercase snake_case,
object_verb, never built dynamically. Browser and server events have different names, so a conversion is
counted once, on the server.

| Event | Where | Properties |
|---|---|---|
| `$pageview`, `$pageleave` | browser, automatic | URL, referrer, UTMs |
| `cta_click` | browser, `data-track` on header, feature, answer, pricing and /tools buttons | `cta_location`, `cta_target` (fixed list) |
| `tool_lookup_submit` | browser, each tool's main button | `tool_slug` |
| `tool_result_view` | browser, `data-track-view` on the Post Generator, News Planner and GBP audit results | `tool_slug` |
| `lead_create` / `lead_fail` | server, `/api/lead` and `/api/contact` answer | `form_location`, `service_name`, `duration_ms` or `http_status`, `has_consent` |
| `newsletter_signup_create` / `newsletter_signup_fail` | server, `/api/newsletter` answer | `duration_ms` or `http_status`, `has_consent` |
| `tool_report_generate` | server, every other API route except `waitlist` and `ai-seo-crew` | `api_route`, `tool_slug`, `is_success`, `http_status`, `duration_ms`, `has_consent` |
| `$exception` | browser (uncaught errors, unhandled rejections) and server (thrown errors; every API answer of 500 or more as `ApiError`) | route, method, status; 5xx grouped by `$exception_fingerprint` `api-error:<route>:<status>` |

Events never carry what a visitor typed. Emails are scrubbed from URLs, error messages and properties
(`before_send` in the browser, `beforeSend` on the server).

**Add an event:** add it to `events.ts` with its properties and where it fires; send it with `data-track`,
`track()` or `trackServer()`; add a row above. The guard test rejects markup names not in the catalog.

## Error tracking

- **Browser:** `capture_exceptions: true` in the snippet sends uncaught errors and unhandled promise
  rejections, after the visitor answers the banner
  ([web error tracking](https://posthog.com/docs/error-tracking/installation/web)).
- **Server, thrown:** the middleware catches errors thrown by pages and API routes, sends them with
  `captureException`, and rethrows them unchanged.
- **Server, handled:** most API routes catch their own failures and answer 5xx. Every answer of 500 or more
  is sent as an `ApiError` ("POST /api/lead returned 502") with `route`, `method`, `status` and
  `has_consent`, and a fixed `$exception_fingerprint` per route and status, so one outage is one issue
  ([custom grouping](https://posthog.com/docs/error-tracking/grouping-issues)). 4xx answers are the
  visitor's input, not errors, and are not sent; the AI SEO Crew webhook reports its own 422s, because no
  visitor sees them. No request or response body is ever read.
- **Source maps:** uploaded at build by `@posthog/rollup-plugin` when `POSTHOG_PERSONAL_API_KEY` and
  `POSTHOG_PROJECT_ID` are set, then deleted from the output, so stack traces are readable in PostHog.
- **Alerts (PostHog side, see the checklist):** "Issue created or reopened" and spike alerts
  ([alerts](https://posthog.com/docs/error-tracking/alerts)).

## Environment variables

| Variable | Where | What |
|---|---|---|
| `PUBLIC_POSTHOG_KEY` | Vercel **Production** only (and local `.env` with a dev project's key) | Project API key (`phc_…`). Public by design. |
| `PUBLIC_POSTHOG_API_HOST` | optional | Overrides the proxy host in `src/config/tracking.json`. |
| `POSTHOG_PERSONAL_API_KEY` | Vercel Production, optional | Personal API key with error-tracking **write**, for source map upload. Secret. |
| `POSTHOG_PROJECT_ID` | Vercel Production, optional | Project ID, for source map upload. |

## Owner checklist to switch it on

1. In PostHog (US), **Settings → Project → Web analytics:** turn on **Enable cookieless tracking**. Without it
   PostHog discards declined visitors' events.
2. **Settings → Project → General:** set **IP data capture** to discard.
3. **Settings → Project → Replay:** keep **Record user sessions** on (the site starts recording only after Accept);
   check network body/header capture is off.
4. **Settings → Project → Autocapture & heatmaps:** turn on web vitals if wanted.
5. **Billing:** set a limit per product (PostHog emails at 80% and 100%).
6. **Error tracking → Configuration → Alerting:** add an "Issue created or reopened" alert to Slack (or a
   webhook), and turn on spike alerts with an email to the owner, per
   [alerts](https://posthog.com/docs/error-tracking/alerts). Send a test from the alert page.
   Check **Enable exception autocapture** is on in error tracking settings (the snippet also sets it).
7. **Filter out internal and test users** in project settings.
8. Copy the project API key; in Vercel add `PUBLIC_POSTHOG_KEY` to **Production only**. Optionally add
   `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` for readable stack traces. Redeploy production.
9. Check the Cloudflare proxy sends `/static/*` **and** `/array/*` to `us-assets.i.posthog.com`, everything
   else to `us.i.posthog.com`, and sets `X-Forwarded-For` from `CF-Connecting-IP`.
10. Add `lead_create` as the web analytics conversion goal and build the funnel tool page →
    `tool_lookup_submit` → `tool_result_view` → `lead_create`.
11. Load the site with `?__posthog_debug=true`: no requests before answering the banner; one `$pageview`
    per navigation after Accept, including back/forward.

## Privacy policy additions (draft, not published)

For the owner and counsel to review before the key goes live. Not added to the site or Sanity.

> **Analytics.** We use PostHog, Inc. as our service provider to understand how visitors use this site.
> Before you choose, nothing is collected. If you accept, PostHog sets first-party cookies
> (named `ph_…`) to recognise your browser across visits and across marylandinsights.com and
> seo-fundamentals.marylandinsights.com, and records the pages you view, the buttons you use and errors
> you encounter. If you decline, or your browser sends a Global Privacy Control signal, we only count the
> visit, nothing is stored on your device, and you are not identified.
>
> **Session recording.** If you accept, we may record how pages are used (scrolling, clicks, page
> layout) so we can fix problems. All text and everything you type are hidden in these recordings, and we
> never record the contact page, our free tools, or pages with forms.
>
> **When you contact us.** If you accepted analytics and then submit a form with your email, we link your
> earlier visits on this site to that email in PostHog, to understand which pages and tools led you to us.
>
> **Your choices.** Use "Privacy choices" at the bottom of any page to change your answer at any time.
> We honor Global Privacy Control. We do not sell your personal data or use it for targeted advertising.
> Analytics data is kept for [retention period] and you can ask us to access or delete it at
> [contact address].
