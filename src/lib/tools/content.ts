/**
 * The toolPage content model: one Sanity document per free tool, holding every word
 * a visitor reads. Code holds logic only; it asks for copy by key with `copy()`,
 * which fails the build with the missing keys listed.
 * Schema for the studio: src/data/tools/cms/README.md.
 */
import { sanityClient } from "@/lib/sanity/client";
import { PAGE_LIST_QUERY } from "@/lib/seo/contract.mjs";
import { pickPages } from "@/lib/seo/pages.mjs";
import { tokensOf } from "./text";

export { tradeKey } from "./text";

export type CopyEntry = { _key: string; key: string; value: string };
export type SourceRef = { _key: string; label: string; url: string };
export type FaqItem = { _key: string; _type: "faqItem"; question: string; answer: string };

export type ToolPage = {
  _id: string;
  _type: "toolPage";
  title: string;
  slug: { current: string };
  /** Folder name under src/layouts/components/tools/ whose Tool.astro renders this page. */
  tool: string;
  description: string;
  copy: CopyEntry[];
  sources?: SourceRef[];
  faqs?: FaqItem[];
};

/** Props every tool component receives from the route. */
export type ToolProps = { doc: ToolPage };

/** Copy keys the route itself reads for every tool page. */
export const PAGE_KEYS = ["heroTitle", "heroLead"] as const;
export const PAGE_OPTIONAL_KEYS = ["heroEyebrow", "heroMark"] as const;
/** Needed only when the page has FAQs. The search box, no-match and clear words are the site's own (settings ui.faqs). */
export const FAQ_KEYS = ["faqTitle"] as const;
/** The route's copy keys take no {tokens}: none are filled, so braces would reach visitors. */
export const PAGE_TOKENS = { heroTitle: [], heroLead: [], heroEyebrow: [], heroMark: [] } as const;
export const FAQ_TOKENS = { faqTitle: [] } as const;

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const KEY = /^[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)*$/;
/** How build errors name a document: `toolPage "zip-demand-report" (toolPage-zip-demand-report)`. Safe on a malformed one. */
export const docName = (doc: { _id?: unknown; slug?: { current?: unknown } } | null | undefined) =>
  `toolPage "${String(doc?.slug?.current ?? "?")}" (${String(doc?._id ?? "no _id")})`;

/** Problems with the `_key`s of a list: Sanity needs one on every item, unique within the list. */
function keyProblems(list: any[], field: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  list.forEach((item: any, i: number) => {
    if (!isText(item?._key)) out.push(`${field}[${i}]._key is missing`);
    else if (seen.has(item._key)) out.push(`${field} _key "${item._key}" appears twice`);
    else seen.add(item._key);
  });
  return out;
}

/** Every problem with a document's shape, as editor-readable lines. Empty when it is usable. */
export function problemsOf(doc: unknown): string[] {
  if (!doc || typeof doc !== "object") return ["is missing"];
  const d = doc as Record<string, any>;
  const out: string[] = [];
  if (!isText(d._id)) out.push("_id is missing");
  if (d._type !== "toolPage") out.push(`_type must be "toolPage", not "${String(d._type)}"`);
  for (const f of ["title", "description", "tool"]) if (!isText(d[f])) out.push(`${f} is empty`);
  if (!isText(d.slug?.current)) out.push("slug.current is empty");
  if (isText(d.tool) && !/^[a-z0-9-]+$/.test(d.tool)) out.push(`tool "${d.tool}" must be a lowercase folder name`);
  if (!Array.isArray(d.copy)) out.push("copy must be a list");
  else {
    const seen = new Set<string>();
    d.copy.forEach((c: any, i: number) => {
      if (!isText(c?.key) || !KEY.test(c.key)) out.push(`copy[${i}].key "${String(c?.key)}" must be a camelCase key`);
      else if (seen.has(c.key)) out.push(`copy key "${c.key}" appears twice`);
      else seen.add(c.key);
      if (typeof c?.value !== "string") out.push(`copy "${String(c?.key)}" value must be text`);
    });
    out.push(...keyProblems(d.copy, "copy"));
  }
  if (d.sources !== undefined && d.sources !== null) {
    if (!Array.isArray(d.sources)) out.push("sources must be a list");
    else d.sources.forEach((s: any, i: number) => {
      if (!isText(s?.label)) out.push(`sources[${i}].label is empty`);
      if (!isText(s?.url) || !/^https:\/\//.test(s.url)) out.push(`sources[${i}].url must be an https URL`);
    });
    if (Array.isArray(d.sources)) out.push(...keyProblems(d.sources, "sources"));
  }
  if (d.faqs !== undefined && d.faqs !== null) {
    if (!Array.isArray(d.faqs)) out.push("faqs must be a list");
    else d.faqs.forEach((f: any, i: number) => {
      if (f?._type !== "faqItem") out.push(`faqs[${i}]._type must be "faqItem"`);
      if (!isText(f?.question) || !isText(f?.answer)) out.push(`faqs[${i}] needs a question and an answer`);
    });
    if (Array.isArray(d.faqs)) out.push(...keyProblems(d.faqs, "faqs"));
  }
  return out;
}

/** The document, typed, or a build error listing everything wrong with it. */
export function assertToolPage(doc: unknown): ToolPage {
  const problems = problemsOf(doc);
  if (problems.length) throw new Error(`${docName(doc as any)} cannot be built:\n- ${problems.join("\n- ")}`);
  return doc as ToolPage;
}

type CopyOptions<O extends string> = {
  /** Keys that may be absent or empty; they come back undefined. */
  optional?: readonly O[];
  /**
   * For templates: the only {tokens} each key may use. Any other token fails the build.
   * Give [] for a key shown as-is, so an editor's stray "{year}" fails the build instead of showing.
   * Every key named here must also be in `keys` or `optional`.
   */
  tokens?: Partial<Record<string, readonly string[]>>;
};

/**
 * The copy a component needs, as a typed record. Throws, listing every missing or empty
 * required key and every template that uses a token the code does not supply.
 *
 *   const t = copy(doc, ["pickLabel", "countLine"], { optional: ["note"], tokens: { countLine: ["count", "county"] } });
 *   fill(t.countLine, { count: formatNumber(n), county: c.name });
 */
export function copy<const K extends string, const O extends string = never>(
  doc: ToolPage,
  keys: readonly K[],
  options: CopyOptions<O> = {},
): Record<K, string> & Partial<Record<O, string>> {
  const byKey = new Map(doc.copy.map((c) => [c.key, c.value]));
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const k of keys) {
    const v = byKey.get(k);
    if (isText(v)) out[k] = v;
    else missing.push(k);
  }
  for (const k of options.optional ?? []) {
    const v = byKey.get(k);
    if (isText(v)) out[k] = v;
  }
  const badTokens: string[] = [];
  const requested = new Set<string>([...keys, ...(options.optional ?? [])]);
  const stray = Object.keys(options.tokens ?? {}).filter((k) => !requested.has(k));
  if (stray.length) throw new Error(`copy(): tokens are declared for ${stray.join(", ")}, which are not among the requested keys (a misspelling turns the check off).`);
  for (const [k, allowed] of Object.entries(options.tokens ?? {})) {
    if (!allowed || out[k] === undefined) continue;
    const extra = tokensOf(out[k]).filter((t) => !allowed.includes(t));
    if (extra.length) badTokens.push(`"${k}" uses ${extra.map((t) => `{${t}}`).join(", ")}; it may use ${allowed.length ? allowed.map((t) => `{${t}}`).join(", ") : "no tokens"}`);
  }
  if (missing.length || badTokens.length) {
    const lines = [...(missing.length ? [`missing copy: ${missing.join(", ")}`] : []), ...badTokens];
    throw new Error(`${docName(doc)} (tool "${doc.tool}"):\n- ${lines.join("\n- ")}`);
  }
  return out as Record<K, string> & Partial<Record<O, string>>;
}

/**
 * The entries of a copy record named by `keys`, for the words a tool hands its script or view.
 * With `strip`, each key loses that prefix: pick(t, ["bidError.empty"], "bidError.") gives { empty: ... }.
 */
export function pick<const K extends string>(t: Partial<Record<string, string>>, keys: readonly K[]): Record<K, string>;
export function pick(t: Partial<Record<string, string>>, keys: readonly string[], strip: string): Record<string, string>;
export function pick(t: Partial<Record<string, string>>, keys: readonly string[], strip = ""): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k.startsWith(strip) ? k.slice(strip.length) : k, t[k] as string]));
}

/** Published toolPage documents, by the same rules every other page type uses. */
async function toolRows(): Promise<Array<{ _id: string; _type: string; slug: { current: string } }>> {
  // LOCAL PREVIEW ONLY (uncommitted): list the branch's tool pages instead of Sanity's.
  if (process.env.TOOLS_LOCAL_FIXTURES === "1") {
    const fs = await import("node:fs");
    const dir = "src/data/tools/cms";
    return fs.readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".card.json"))
      .map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"))).filter((d) => d._type === "toolPage")
      .map((d) => ({ _id: d._id, _type: d._type, slug: d.slug }));
  }
  const rows: any[] = await sanityClient.fetch(PAGE_LIST_QUERY);
  const { routes } = pickPages(rows);
  return rows.filter((r) => r._type === "toolPage" && routes.has(r._id));
}

/**
 * Every published tool page's slug and document id, for getStaticPaths. Empty until content is
 * loaded (and until `toolPage` is in ROUTES; see src/data/tools/cms/README.md), which builds cleanly.
 */
export async function getToolPagePaths(): Promise<Array<{ slug: string; id: string }>> {
  return (await toolRows()).map((r) => ({ slug: r.slug.current, id: r._id }));
}

/** Slugs of every published tool page. */
export async function getToolPageSlugs(): Promise<string[]> {
  return (await getToolPagePaths()).map((p) => p.slug);
}

export const TOOL_PAGE_QUERY = `*[_type == "toolPage" && _id == $id][0]{_id, _type, title, slug, tool, description, copy, sources, faqs}`;

/** One tool page by document id (from getToolPagePaths), validated: one query per page. */
export async function getToolPageById(id: string): Promise<ToolPage> {
  // LOCAL PREVIEW ONLY (uncommitted): read the branch's JSON instead of Sanity.
  const doc = process.env.TOOLS_LOCAL_FIXTURES === "1"
    ? JSON.parse((await import("node:fs")).readFileSync(`src/data/tools/cms/${id.replace(/^toolPage-/, "")}.json`, "utf8"))
    : await sanityClient.fetch(TOOL_PAGE_QUERY, { id });
  if (!doc) throw new Error(`No toolPage document has the id "${id}".`);
  return assertToolPage(doc);
}

/** The published tool page at a slug, validated. Throws when it is missing or malformed. */
export async function getToolPage(slug: string): Promise<ToolPage> {
  const id = (await toolRows()).find((r) => r.slug.current === slug)?._id;
  if (!id) throw new Error(`No published toolPage has the slug "${slug}".`);
  return getToolPageById(id);
}

/**
 * A link target from copy, checked at build so an editor's typo fails the build instead of
 * shipping a broken link. It must be an https URL; with `allowPath`, a path on this site
 * ("/contact", never "//host") is accepted too. With `optional`, an absent or empty key gives
 * undefined; a present but malformed one still fails.
 *
 *   const lookupHref = copyLink(doc, "lookupHref");
 *   const ctaHref = copyLink(doc, "ctaHref", { allowPath: true, optional: true });
 */
export function copyLink(doc: ToolPage, key: string, options?: { allowPath?: boolean; optional?: false }): string;
export function copyLink(doc: ToolPage, key: string, options: { allowPath?: boolean; optional: true }): string | undefined;
export function copyLink(doc: ToolPage, key: string, { allowPath = false, optional = false }: { allowPath?: boolean; optional?: boolean } = {}): string | undefined {
  const t = optional ? copy(doc, [], { optional: [key], tokens: { [key]: [] } }) : copy(doc, [key], { tokens: { [key]: [] } });
  const raw = (t as Record<string, string | undefined>)[key];
  if (raw === undefined) return undefined;
  const href = raw.trim();
  if (isLink(href, allowPath)) return href;
  throw new Error(`${docName(doc)}: copy "${key}" must be an https URL${allowPath ? " or a path on this site" : ""}, not "${href}".`);
}

/** True for an https URL with a host, or (with `allowPath`) a site path such as "/contact". */
export function isLink(href: string, allowPath = false): boolean {
  if (allowPath && /^\/(?![/\\])\S*$/.test(href)) return true;
  try {
    const url = new URL(href);
    return url.protocol === "https:" && url.hostname !== "";
  } catch {
    return false;
  }
}

/** Keys `<prefix><n>` present in the document (prefix1, prefix2, ...), in numeric order. */
export function copyListKeys(doc: ToolPage, prefix: string): string[] {
  if (!KEY.test(prefix)) throw new Error(`copyList(): "${prefix}" is not a copy key prefix.`);
  const pattern = new RegExp(`^${prefix.replace(/\./g, "\\.")}(\\d+)$`);
  return doc.copy
    .map((c) => ({ key: c.key, n: pattern.exec(c.key)?.[1] }))
    .filter((c): c is { key: string; n: string } => c.n !== undefined)
    .sort((a, b) => Number(a.n) - Number(b.n))
    .map((c) => c.key);
}

/**
 * A numbered list from copy (keys `<prefix>1`, `<prefix>2`, ...), in numeric order, so editors add,
 * remove or reword items in Sanity without a code change. Fails the build when the list has fewer
 * than `min` items (default 1), when an item is blank, or when an item uses a {token} it may not
 * (items are shown as written unless `tokens` lists the ones the code fills).
 *
 *   const steps = copyList(doc, "step");             // step1, step2, step10 ...
 */
export function copyList(doc: ToolPage, prefix: string, { min = 1, tokens = [] }: { min?: number; tokens?: readonly string[] } = {}): string[] {
  const keys = copyListKeys(doc, prefix);
  if (keys.length < min) throw new Error(`${docName(doc)}: copy needs at least ${min} "${prefix}<n>" item${min === 1 ? "" : "s"} (from "${prefix}1"), found ${keys.length}.`);
  const t = copy(doc, keys, { tokens: Object.fromEntries(keys.map((k) => [k, tokens])) });
  return keys.map((k) => t[k]);
}
