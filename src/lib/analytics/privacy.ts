/**
 * Privacy rules shared by the browser and server sides of the analytics module. No vendor code here.
 */

/** The visitor's answer to the consent banner. "pending" until they answer (or GPC answers for them). */
export type Consent = "granted" | "denied" | "pending";

const EMAIL = /[A-Z0-9._%+-]+(?:@|%40)[A-Z0-9.-]+\.[A-Z]{2,}/gi;

/** Replace anything that looks like an email address (plain or URL-encoded) with "[email]". */
export const scrubEmails = (value: string): string => value.replace(EMAIL, "[email]");

/** Scrub emails from every string in a value, recursively. Returns a new value; the input is untouched. */
export function scrubDeep<T>(value: T): T {
  if (typeof value === "string") return scrubEmails(value) as T;
  if (Array.isArray(value)) return value.map(scrubDeep) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, scrubDeep(v)])) as T;
  }
  return value;
}

/**
 * Pages where session replay never runs, even after the visitor opts in: the contact page, the free
 * tools (visitors type business names, addresses and emails there), and any page with a form in its
 * main content. Maryland's wiretap law requires everyone's prior consent, so typed data stays out.
 */
const NO_REPLAY_PATHS = [/^\/contact\/?$/, /^\/tools\/.+/, /^\/get-started\/?$/, /^\/start-for-free\/?$/, /^\/enterprise-support\/?$/];

export function replayAllowed(pathname: string, hasMainForm: boolean): boolean {
  return !hasMainForm && !NO_REPLAY_PATHS.some((re) => re.test(pathname));
}

/** True when the browser sends a Global Privacy Control signal (https://globalprivacycontrol.org). */
export const gpcEnabled = (nav: { globalPrivacyControl?: boolean } | undefined): boolean => nav?.globalPrivacyControl === true;
