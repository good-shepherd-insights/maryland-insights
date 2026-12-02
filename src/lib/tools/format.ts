/**
 * Number, money, percent and date formatting for the free tools, on the server and in the browser.
 * Every function returns null for a missing or non-finite value, so the caller shows the page's
 * own "no estimate" copy instead of a made-up zero.
 */

const LOCALE = "en-US";
type Maybe = number | null | undefined;
/** True for a real, finite number (not NaN, not Infinity, not a numeric string). */
export const isFiniteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const ok = (n: Maybe): n is number => isFiniteNumber(n);

/** 12,345 or 1.5 with `digits` decimals. */
export function formatNumber(n: Maybe, digits = 0): string | null {
  return ok(n) ? new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n) : null;
}

/** $412,000; `compact` gives $412K; `digits` keeps cents or tax-rate decimals ($1.0600). */
export function formatMoney(n: Maybe, { compact = false, digits = 0 }: { compact?: boolean; digits?: number } = {}): string | null {
  if (!ok(n)) return null;
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: "USD",
    ...(compact ? { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 } : { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  }).format(n);
}

/** A whole percent (42 for 42%) as "42%". */
export function formatPercent(n: Maybe, digits = 0): string | null {
  return ok(n) ? new Intl.NumberFormat(LOCALE, { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n / 100) : null;
}

/**
 * Share as a whole percent, or null when either side is missing or the whole is zero.
 * The only copy of this rule: data.ts re-exports it as `share`, and browser code imports it here
 * so it never loads the data files.
 */
export function shareOf(part: Maybe, whole: Maybe): number | null {
  const exact = percentOf(part, whole);
  return exact === null ? null : Math.round(exact);
}

/** The same share unrounded (37.5 for 3 of 8), for comparing shares before they are shown. Same null rule. */
export function percentOf(part: Maybe, whole: Maybe): number | null {
  return !ok(part) || !ok(whole) || whole === 0 ? null : (100 * part) / whole;
}

/** "37%" of a whole, or null. */
export function formatShare(part: Maybe, whole: Maybe): string | null {
  return formatPercent(shareOf(part, whole));
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
/** Two digits for a date or clock part: 5 as "05". */
export const pad = (n: number) => String(n).padStart(2, "0");
/** The visitor's calendar day as YYYY-MM-DD (a date input's value), in their own time zone. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * A date as "November 29, 2026" (long), "Nov 29, 2026" (short) or "November 2026" (month).
 * Plain dates are read as calendar days, never shifted by the reader's time zone.
 */
export function formatDate(value: string | Date | null | undefined, style: "long" | "short" | "month" = "long"): string | null {
  if (value === null || value === undefined || value === "") return null;
  let when: Date;
  let monthOnly = style === "month";
  if (value instanceof Date) when = value;
  else if (DAY.test(value)) {
    const [, y, m, d] = DAY.exec(value)!;
    when = new Date(Date.UTC(+y, +m - 1, +d));
  } else if (MONTH.test(value)) {
    const [, y, m] = MONTH.exec(value)!;
    when = new Date(Date.UTC(+y, +m - 1, 1));
    monthOnly = true;
  } else when = new Date(value);
  if (Number.isNaN(when.getTime())) return null;
  const opts: Intl.DateTimeFormatOptions = monthOnly
    ? { year: "numeric", month: "long" }
    : { year: "numeric", month: style === "short" ? "short" : "long", day: "numeric" };
  return new Intl.DateTimeFormat(LOCALE, { ...opts, timeZone: "UTC" }).format(when);
}

