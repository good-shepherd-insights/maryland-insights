/**
 * MBE goal calculator logic (tool: mbe-goal-calculator). Pure functions shared by the tool's
 * server render and its browser script; no copy, no data files.
 *
 * Money is held as whole cents and percents as integer ten-thousandths of a percent, so no
 * float rounding ever reaches a result. A goal's dollars are rounded UP to the cent: the
 * figure is a floor the prime must reach, so it never shows a cent short.
 */

export type MoneyError = "empty" | "invalid" | "negative" | "precision" | "tooLarge";
export type PercentError = "empty" | "invalid" | "negative" | "precision" | "overHundred";
export const MONEY_ERRORS: readonly MoneyError[] = ["empty", "invalid", "negative", "precision", "tooLarge"];
export const PERCENT_ERRORS: readonly PercentError[] = ["empty", "invalid", "negative", "precision", "overHundred"];

export type Parsed<T, E extends string> = { ok: true; value: T } | { ok: false; error: E };

/** A percent as an exact integer: `e4` is the percent times 10,000 (29.5% is 295000). */
export type Percent = { e4: number; decimals: number };

/** Largest bid accepted: $999,999,999,999.99, well inside exact integer range as cents. */
export const MAX_BID_CENTS = 99_999_999_999_999;
/** Decimal places a percent may carry. */
export const PERCENT_DECIMALS = 4;
/** Sub-goal rows a visitor may add. */
export const MAX_SUBGOALS = 8;
/** Longest sub-goal name kept (it is the visitor's own text, shown back to them only). */
export const SUBGOAL_LABEL_MAX = 80;

const SPACES = /[\s   _]/g;
const MINUS = /^[-−‒–]/;
const DECIMAL = /^(?:(\d+)(?:\.(\d*))?|\.(\d+))$/;
const GROUPED = /^\d{1,3}(?:,\d{3})+$/;
const SUFFIX: Record<string, number> = { k: 3, m: 6, mm: 6, b: 9, bn: 9 };

/** Integer and fraction digits of a plain decimal ("12.5", ".5", "12."), or null. */
function digitsOf(s: string): { int: string; frac: string } | null {
  const m = DECIMAL.exec(s);
  if (!m) return null;
  return m[3] !== undefined ? { int: "0", frac: m[3] } : { int: m[1], frac: m[2] ?? "" };
}

/** Digits scaled by 10^shift as a safe integer, or null when it would not fit exactly. */
function scaled(int: string, frac: string, shift: number): number | null {
  const all = (int + frac.padEnd(shift, "0")).replace(/^0+(?=\d)/, "");
  const n = Number(all);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * A bid amount typed by a visitor, as whole cents. Accepts "$1,250,000", "1250000.50",
 * " 1 250 000 ", "1.25m", "750k", "2bn". Rejects negatives ("-5", "(5)"), misplaced commas,
 * fractions of a cent and amounts above MAX_BID_CENTS.
 */
export function parseMoney(input: unknown): Parsed<number, MoneyError> {
  if (typeof input !== "string" && typeof input !== "number") return { ok: false, error: "invalid" };
  let s = String(input).replace(SPACES, "").toLowerCase();
  if (s === "") return { ok: false, error: "empty" };
  if (MINUS.test(s) || /^\(.*\)$/.test(s)) return { ok: false, error: "negative" };
  s = s.replace(/^\+/, "").replace(/^(?:us)?\$/, "").replace(/^usd/, "").replace(/usd$/, "");
  if (MINUS.test(s)) return { ok: false, error: "negative" };
  const suffix = /^(.*?)(bn|mm|[kmb])$/.exec(s);
  const exponent = suffix ? SUFFIX[suffix[2]] : 0;
  let body = suffix ? suffix[1] : s;
  const [intPart, ...rest] = body.split(".");
  if (intPart.includes(",")) {
    if (!GROUPED.test(intPart) || rest.length > 1) return { ok: false, error: "invalid" };
    body = [intPart.replace(/,/g, ""), ...rest].join(".");
  }
  const d = digitsOf(body);
  if (!d) return { ok: false, error: "invalid" };
  // Cents need the fraction to end within exponent + 2 places.
  const frac = d.frac.replace(/0+$/, "");
  if (frac.length > exponent + 2) return { ok: false, error: "precision" };
  if (d.int.replace(/^0+/, "").length > 15) return { ok: false, error: "tooLarge" };
  const cents = scaled(d.int, frac, exponent + 2);
  if (cents === null || cents > MAX_BID_CENTS) return { ok: false, error: "tooLarge" };
  return { ok: true, value: cents };
}

/**
 * A goal percent typed by a visitor ("29", "29%", "7.5 %", ".25"), exact to PERCENT_DECIMALS places.
 * Rejects negatives and anything above 100.
 */
export function parsePercent(input: unknown): Parsed<Percent, PercentError> {
  if (typeof input !== "string" && typeof input !== "number") return { ok: false, error: "invalid" };
  let s = String(input).replace(SPACES, "");
  if (s === "") return { ok: false, error: "empty" };
  if (MINUS.test(s) || /^\(.*\)$/.test(s)) return { ok: false, error: "negative" };
  s = s.replace(/^\+/, "").replace(/%$/, "");
  if (MINUS.test(s)) return { ok: false, error: "negative" };
  const d = digitsOf(s);
  if (!d) return { ok: false, error: "invalid" };
  const frac = d.frac.replace(/0+$/, "");
  // Over 100 is the more useful message, so check it before precision ("100.00001").
  const int = d.int.replace(/^0+/, "");
  if (int.length > 3 || Number(int) > 100 || (Number(int) === 100 && frac !== "")) return { ok: false, error: "overHundred" };
  if (frac.length > PERCENT_DECIMALS) return { ok: false, error: "precision" };
  const e4 = scaled(d.int, frac, PERCENT_DECIMALS)!;
  if (e4 > 100 * 10 ** PERCENT_DECIMALS) return { ok: false, error: "overHundred" };
  return { ok: true, value: { e4, decimals: frac.length } };
}

/** The share of a bid a percent asks for, in cents, rounded up to the next cent. */
export function goalCents(bidCents: number, percent: Percent): number {
  if (!Number.isSafeInteger(bidCents) || bidCents < 0) throw new RangeError(`Bid must be whole, non-negative cents: ${bidCents}`);
  const whole = BigInt(100 * 10 ** PERCENT_DECIMALS);
  const product = BigInt(bidCents) * BigInt(percent.e4);
  return Number((product + whole - 1n) / whole);
}

/** Cents as dollars for display with formatMoney(..., { digits: 2 }). */
export const dollars = (cents: number) => cents / 100;

/** A percent as the whole-percent number formatPercent takes, and the decimals to show. */
export const percentValue = (p: Percent) => ({ value: p.e4 / 10 ** PERCENT_DECIMALS, digits: p.decimals });

/** Decimal places to show for a sum of percents: the most any of them used. */
export const sumPercent = (list: readonly Percent[]): Percent => ({
  e4: list.reduce((n, p) => n + p.e4, 0),
  decimals: list.reduce((n, p) => Math.max(n, p.decimals), 0),
});

/** A visitor's sub-goal name: trimmed, single-spaced, capped. Shown back with textContent only. */
export const cleanLabel = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, SUBGOAL_LABEL_MAX) : "");

export type SubgoalInput = { label: string; percent: string };
export type SubgoalResult = { label: string; percent: Parsed<Percent, PercentError>; cents: number | null };
export type Calculation = {
  bid: Parsed<number, MoneyError>;
  goal: Parsed<Percent, PercentError>;
  /** Dollars (in cents) the goal asks the prime to subcontract to certified MBEs; null until both inputs are valid. */
  need: number | null;
  subgoals: SubgoalResult[];
  /** Sum of the valid sub-goal rows; null when no row is valid or the bid is not. */
  subTotal: { percent: Percent; cents: number } | null;
};

/**
 * The whole calculator. Sub-goal rows with an empty percent are ignored in the total and get
 * no figure. A sub-goal's dollars are its own share of the bid, rounded up like the goal's,
 * and the total is the sum of the rows as shown.
 */
export function calculate(bidInput: string, goalInput: string, subInputs: readonly SubgoalInput[] = []): Calculation {
  const bid = parseMoney(bidInput);
  const goal = parsePercent(goalInput);
  const need = bid.ok && goal.ok ? goalCents(bid.value, goal.value) : null;
  const subgoals = subInputs.slice(0, MAX_SUBGOALS).map((s): SubgoalResult => {
    const percent = parsePercent(s.percent);
    return { label: cleanLabel(s.label), percent, cents: bid.ok && percent.ok ? goalCents(bid.value, percent.value) : null };
  });
  const valid = subgoals.filter((s): s is SubgoalResult & { percent: { ok: true; value: Percent }; cents: number } => s.percent.ok && s.cents !== null);
  const subTotal = valid.length
    ? { percent: sumPercent(valid.map((s) => s.percent.value)), cents: valid.reduce((n, s) => n + s.cents, 0) }
    : null;
  return { bid, goal, need, subgoals, subTotal };
}
