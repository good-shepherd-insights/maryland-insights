/**
 * The tracking plan as code: every event the site sends and its properties. Names follow PostHog's
 * naming guidance (lowercase snake_case, object_verb, a fixed verb list, never built dynamically:
 * https://posthog.com/docs/product-analytics/best-practices). Browser events record intent; server
 * events are the source of truth for conversions, so the two never share a name and nothing is counted
 * twice. Events never carry form contents, emails, phone numbers or addresses.
 *
 * To add an event: add it here with its properties and where it fires, send it with `track()` (browser,
 * `@/lib/analytics`) or `trackServer()` (server, `@/lib/analytics/server`), and list it in docs/ANALYTICS.md.
 */

/** Where a call-to-action points. A fixed list, so reports group cleanly. */
export type CtaTarget = "email_sales" | "contact" | "tool_open" | "tools" | "service" | "newsletter" | "other";

export interface BrowserEvents {
  /** A link or button marked `data-track="cta_click"` was clicked. */
  cta_click: { cta_location: string; cta_target: CtaTarget };
  /** A free tool's lookup or generate button was pressed (`data-track="tool_lookup_submit"`). */
  tool_lookup_submit: { tool_slug: string };
  /** A free tool's result became visible (`data-track-view="tool_result_view"`). */
  tool_result_view: { tool_slug: string };
}

export interface ServerEvents {
  /** /api/lead or /api/contact answered OK: the CRM accepted the lead. The primary conversion. */
  lead_create: { form_location: string; service_name?: string; duration_ms: number; has_consent: boolean };
  /** /api/lead or /api/contact answered with an error. */
  lead_fail: { form_location: string; service_name?: string; http_status: number; has_consent: boolean };
  /** /api/newsletter answered OK. */
  newsletter_signup_create: { duration_ms: number; has_consent: boolean };
  /** /api/newsletter answered with an error. */
  newsletter_signup_fail: { http_status: number; has_consent: boolean };
  /** A tool's API route answered (any status). */
  tool_report_generate: { api_route: string; tool_slug?: string; is_success: boolean; http_status: number; duration_ms: number; has_consent: boolean };
}

export type BrowserEventName = keyof BrowserEvents;
export type ServerEventName = keyof ServerEvents;

/** Every event name, for the checks that markup and code only use catalog events. */
export const BROWSER_EVENTS: readonly BrowserEventName[] = ["cta_click", "tool_lookup_submit", "tool_result_view"];
export const SERVER_EVENTS: readonly ServerEventName[] = ["lead_create", "lead_fail", "newsletter_signup_create", "newsletter_signup_fail", "tool_report_generate"];
export const CTA_TARGETS: readonly CtaTarget[] = ["email_sales", "contact", "tool_open", "tools", "service", "newsletter", "other"];
