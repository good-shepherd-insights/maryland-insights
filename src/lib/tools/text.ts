/**
 * Copy templates for the free tools. A template may embed live figures as {token};
 * the words around them always come from the tool's Sanity document.
 * Pure functions only, so tool pages and their browser scripts share one copy.
 */

const TOKEN = /\{(\w+)\}/g;

export type Values = Record<string, string | number>;

/** The distinct {token} names a template uses, in order of first use. */
export function tokensOf(template: string): string[] {
  return [...new Set(Array.from(template.matchAll(TOKEN), (m) => m[1]))];
}

/**
 * Put values into a template. Throws when the template needs a value it was not given,
 * so a wrong token fails the build (server) or shows in the console (browser) instead of
 * printing "{count}" to a visitor.
 */
export function fill(template: string, values: Values = {}): string {
  const missing = tokensOf(template).filter((t) => !Object.hasOwn(values, t));
  if (missing.length) throw new Error(`Copy "${template}" needs ${missing.map((t) => `{${t}}`).join(", ")}.`);
  return template.replace(TOKEN, (_, t: string) => String(values[t]));
}

/**
 * The copy key holding a trade's name, by its NAICS code: "trade238160". Every tool that offers the
 * County Business Patterns trades names them with these keys. Pure, so browser scripts use it too;
 * content.ts re-exports it with the other copy helpers.
 */
export const tradeKey = <N extends string>(naics: N) => `trade${naics}` as const;

/** How build errors name a document: `toolPage "zip-demand-report" (toolPage-zip-demand-report)`. Safe on a malformed one. */
export const docName = (doc: { _id?: unknown; slug?: { current?: unknown } } | null | undefined) =>
  `toolPage "${String(doc?.slug?.current ?? "?")}" (${String(doc?._id ?? "no _id")})`;

/** A tokens map for copy keys shown as written: none may use a {token} (see copy() in content.ts). */
export const noTokens = (keys: readonly string[]): Record<string, readonly string[]> => Object.fromEntries(keys.map((k) => [k, []]));

/** JSON for a <script type="application/json"> block: closing tags and comments cannot break out. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
