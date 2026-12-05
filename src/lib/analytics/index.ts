/**
 * The site's browser analytics module. Pages, tools and components use only this file; nothing else
 * imports or calls PostHog (a test enforces it: tests/tools/analytics/guard.tools.ts).
 *
 *   track(event, props)      send a catalog event (src/lib/analytics/events.ts)
 *   captureError(err, props) report an error to error tracking
 *   identify(email, props)   link this visitor to a person, only after consent
 *   setConsent / getConsent  the consent banner's answer
 *
 * Markup stays vendor-free: `data-track="<event>"` plus `data-track-<prop>="<value>"` on a link or
 * button sends the event on click; `data-track-view="<event>"` sends it once when the element first
 * becomes visible. One listener on `document` covers every page, including after view transitions.
 */
import { BROWSER_EVENTS, type BrowserEventName, type BrowserEvents } from "./events";
import { gpcEnabled, replayAllowed, scrubDeep, type Consent } from "./privacy";
import type { BrowserAdapter } from "./adapters/types";

let adapter: BrowserAdapter | null = null;
let consent: Consent = "pending";
let ready = false;
const listeners = new Set<(c: Consent) => void>();

const isCatalogEvent = (name: string): name is BrowserEventName => (BROWSER_EVENTS as readonly string[]).includes(name);

/** Send a catalog event. Nothing is sent before the visitor answers the banner. */
export function track<E extends BrowserEventName>(event: E, properties: BrowserEvents[E]): void {
  if (!adapter || !ready || consent === "pending") return;
  adapter.capture(event, scrubDeep(properties as Record<string, unknown>));
}

/** Report an error. Nothing is sent before the visitor answers the banner (server errors cover that gap). */
export function captureError(error: unknown, properties: Record<string, unknown> = {}): void {
  if (!adapter || !ready || consent === "pending") return;
  adapter.captureException(error, scrubDeep(properties));
}

/** Link this browser to a person by email (lowercased, trimmed). Only with consent. */
export function identify(email: string, properties: Record<string, unknown> = {}): void {
  if (!adapter || !ready || consent !== "granted") return;
  const id = email.trim().toLowerCase();
  if (!id) return;
  adapter.identify(id, { ...properties, email: id });
}

export const getConsent = (): Consent => consent;

/** True once analytics is running on this page (a key is set); the banner shows only then. */
export const analyticsActive = (): boolean => !!adapter && ready;

/** Subscribe to consent changes (the banner uses it). Returns an unsubscribe function. */
export function onConsentChange(fn: (c: Consent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Record the visitor's answer. "granted" turns on cookies, replay (allowed pages) and server linking. */
export function setConsent(answer: "granted" | "denied"): void {
  if (!adapter) return;
  if (answer === "granted") adapter.optIn();
  else adapter.optOut();
  consent = answer;
  applyConsent();
  listeners.forEach((fn) => fn(consent));
}

function applyConsent(): void {
  if (!adapter) return;
  if (consent === "granted") {
    adapter.linkServerRequests([location.hostname]);
    applyReplay();
  } else {
    adapter.linkServerRequests([]);
    adapter.stopReplay();
  }
}

function applyReplay(): void {
  if (!adapter || consent !== "granted") return;
  if (replayAllowed(location.pathname, !!document.querySelector("main form"))) adapter.startReplay();
  else adapter.stopReplay();
}

/** `data-track-tool-slug="x"` → `{ tool_slug: "x" }`. */
function propsOf(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(el.dataset)) {
    if (!key.startsWith("track") || key === "track" || key === "trackView" || value === undefined) continue;
    const name = key.slice(5).replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    out[name] = value;
  }
  return out;
}

function onClick(e: Event): void {
  const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-track]");
  const name = el?.dataset.track;
  if (el && name && isCatalogEvent(name)) track(name, propsOf(el) as never);
}

let views: IntersectionObserver | null = null;
function watchViews(): void {
  views?.disconnect();
  if (typeof IntersectionObserver === "undefined") return;
  views = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target as HTMLElement;
      const name = el.dataset.trackView;
      views?.unobserve(el);
      if (name && isCatalogEvent(name)) track(name, propsOf(el) as never);
    }
  });
  document.querySelectorAll<HTMLElement>("[data-track-view]").forEach((el) => views!.observe(el));
}

/**
 * Start the module with a vendor adapter. Called once per page load by the consent banner's script.
 * A browser sending Global Privacy Control with no stored answer is recorded as "denied".
 */
export function initAnalytics(a: BrowserAdapter | null, nav: { globalPrivacyControl?: boolean } = navigator as Navigator & { globalPrivacyControl?: boolean }): void {
  if (adapter || !a) return;
  adapter = a;
  document.addEventListener("click", onClick, { capture: true });
  document.addEventListener("astro:page-load", () => { watchViews(); applyReplay(); });
  a.onReady(() => {
    ready = true;
    consent = a.consentStatus();
    if (consent === "pending" && gpcEnabled(nav)) setConsent("denied");
    else applyConsent();
    watchViews();
    listeners.forEach((fn) => fn(consent));
  });
}

/** Tests only: forget the adapter and state. */
export function resetAnalyticsForTests(): void {
  adapter = null; consent = "pending"; ready = false; listeners.clear(); views?.disconnect(); views = null;
}
