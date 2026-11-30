/**
 * Server side of POST /api/business-site (Local News Planner): reads the owner's own homepage, and one
 * contact or about page when the homepage lacks an address or phone, and pulls the business details the
 * site itself publishes. No paid service, nothing stored.
 *
 * Safety: every address, including each redirect, passes the shared SSRF guard (guard() and
 * pinnedFetch() from ../sitepages-read: http(s) only, no credentials or ports, a public host name, and
 * every resolved address public, checked again at connect time). At most 3 redirects, 6 seconds and
 * 1.5 MB per page, HTML only.
 *
 * What it reads, in order: JSON-LD (LocalBusiness, Organization and their subtypes), schema.org
 * microdata, then og:site_name, og:title or <title> for the name, the meta or og description, og:image,
 * apple-touch-icon or icon for a picture, and tel: links for the phone. An address comes only from
 * structured data; it is never guessed from page text.
 */
import { decodeBody, guard, pinnedFetch, type Lookup } from "../sitepages-read";
import { homepage } from "@/lib/schemaCheck";

export type SiteDetails = {
  name: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  type: string | null;
  description: string | null;
  /** An absolute https address of a logo or photo the site publishes; shown, never downloaded. */
  image: string | null;
};
export const EMPTY_DETAILS: SiteDetails = { name: null, address: null, phone: null, website: null, type: null, description: null, image: null };

export const SITE_LIMITS = { maxRedirects: 3, timeoutMs: 6000, maxBytes: 1_500_000 } as const;
const UA = "Mozilla/5.0 (compatible; MarylandInsightsLocalNewsPlanner/1.0; +https://marylandinsights.com/tools/local-news-planner)";

// ---- text helpers -----------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "...", copy: "©", reg: "®" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const clean = (s: unknown, max = 300): string | null => {
  if (typeof s !== "string") return null;
  const t = decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};
const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? null) : null;
};
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) ?? [];

/** An absolute https address for a picture, resolved against the page; null for anything else. */
export function httpsUrl(value: unknown, base: string): string | null {
  if (typeof value !== "string" || !value.trim() || /^data:/i.test(value.trim())) return null;
  try {
    const u = new URL(decodeEntities(value.trim()), base);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

// ---- JSON-LD ------------------------------------------------------------------------------------------

type Node = Record<string, unknown>;
const NOT_A_BUSINESS = new Set([
  "WebSite", "WebPage", "AboutPage", "ContactPage", "CollectionPage", "ItemPage", "BreadcrumbList", "ListItem", "ImageObject", "VideoObject",
  "Person", "Article", "BlogPosting", "NewsArticle", "SearchAction", "ItemList", "Product", "Offer", "AggregateOffer", "Review", "AggregateRating",
  "Rating", "PostalAddress", "GeoCoordinates", "OpeningHoursSpecification", "ContactPoint", "Place", "Event", "FAQPage", "Question", "Answer",
  "SiteNavigationElement", "WPHeader", "WPFooter", "Thing", "Service", "Brand", "Country", "City", "State", "PropertyValue",
]);
const GENERIC = new Set(["Organization", "LocalBusiness", "Corporation", "Store", "ProfessionalService", "Thing"]);

const typesOf = (n: Node): string[] => {
  const t = n["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string").map((x) => x.replace(/^https?:\/\/schema\.org\//, ""));
};
function flatten(v: unknown, out: Node[] = [], depth = 0): Node[] {
  if (depth > 6 || v === null || typeof v !== "object") return out;
  if (Array.isArray(v)) {
    for (const x of v) flatten(x, out, depth + 1);
    return out;
  }
  const n = v as Node;
  if (n["@graph"]) flatten(n["@graph"], out, depth + 1);
  if (n["@type"]) out.push(n);
  return out;
}

/** "AutoRepair" as "Auto repair"; null for a generic organization type. */
export function typeLabel(types: readonly string[]): string | null {
  const t = types.find((x) => !GENERIC.has(x) && !NOT_A_BUSINESS.has(x));
  if (!t) return null;
  const words = t.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase();
  return words[0].toUpperCase() + words.slice(1);
}

/** A schema.org address, as one line: "120 N Market St, Frederick, MD 21701". */
export function addressLine(a: unknown): string | null {
  if (typeof a === "string") return clean(a, 200);
  if (Array.isArray(a)) return addressLine(a[0]);
  if (!a || typeof a !== "object") return null;
  const n = a as Node;
  const street = clean(n.streetAddress, 120);
  const town = clean(n.addressLocality, 60);
  const region = clean(typeof n.addressRegion === "object" ? (n.addressRegion as Node)?.name : n.addressRegion, 30);
  const zip = clean(n.postalCode, 12);
  if (!street && !town) return null;
  return [street, town, [region, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
const firstString = (v: unknown): string | null => {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return firstString(v[0]);
  if (v && typeof v === "object") return firstString((v as Node).url ?? (v as Node).contentUrl);
  return null;
};

function fromJsonLd(html: string, base: string): Partial<SiteDetails> {
  const nodes: Node[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      flatten(JSON.parse(m[1].trim().replace(/^<!--|-->$/g, "")), nodes);
    } catch {
      /* a broken block is skipped */
    }
  }
  const score = (n: Node) => {
    const types = typesOf(n);
    if (!types.length || types.every((t) => NOT_A_BUSINESS.has(t))) return -1;
    return (n.address ? 4 : 0) + (n.telephone ? 2 : 0) + (types.some((t) => !GENERIC.has(t)) ? 1 : 0) + (n.name ? 1 : 0);
  };
  const best = nodes.map((n) => ({ n, s: score(n) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s)[0]?.n;
  if (!best) return {};
  return {
    name: clean(best.name, 120),
    address: addressLine(best.address),
    phone: clean(best.telephone, 40),
    description: clean(best.description, 400),
    type: typeLabel(typesOf(best)),
    image: httpsUrl(firstString(best.logo), base) ?? httpsUrl(firstString(best.image), base),
  };
}

// ---- microdata ------------------------------------------------------------------------------------------

function itemprop(html: string, name: string): string | null {
  const re = new RegExp(`<([a-z0-9]+)\\b[^>]*\\sitemprop\\s*=\\s*["']${name}["'][^>]*>`, "i");
  const m = re.exec(html);
  if (!m) return null;
  const content = attr(m[0], "content");
  if (content) return clean(content, 200);
  const rest = html.slice(m.index + m[0].length);
  const end = rest.search(new RegExp(`</${m[1]}\\s*>`, "i"));
  return clean(end >= 0 ? rest.slice(0, Math.min(end, 600)) : "", 200);
}
function fromMicrodata(html: string): Partial<SiteDetails> {
  if (!/itemtype\s*=\s*["']https?:\/\/schema\.org\//i.test(html)) return {};
  const street = itemprop(html, "streetAddress");
  const town = itemprop(html, "addressLocality");
  const tail = [itemprop(html, "addressRegion"), itemprop(html, "postalCode")].filter(Boolean).join(" ");
  return {
    address: street || town ? [street, town, tail].filter(Boolean).join(", ") : null,
    phone: itemprop(html, "telephone"),
  };
}

// ---- meta tags and links -------------------------------------------------------------------------------

function meta(html: string, key: string): string | null {
  for (const tag of tags(html, "meta")) {
    const k = (attr(tag, "property") ?? attr(tag, "name") ?? "").toLowerCase();
    if (k === key) return attr(tag, "content");
  }
  return null;
}
function linkHref(html: string, rel: RegExp): string | null {
  for (const tag of tags(html, "link")) if (rel.test(attr(tag, "rel") ?? "")) return attr(tag, "href");
  return null;
}
/** The site's name from a <title> like "Smith Bakery | Fresh bread in Frederick": the part before the separator. */
const GENERIC_TITLE = /^(welcome|home|homepage|home page|official site|official website|index)$/i;
const titleName = (t: string | null) => {
  if (!t) return null;
  const parts = t.split(/\s+[|\u2013\u2014-]\s+|\s+::\s+/).map((x) => clean(x, 120)).filter((x): x is string => !!x && !GENERIC_TITLE.test(x));
  return parts[0] ?? null;
};
export function telLink(html: string): string | null {
  for (const tag of tags(html, "a")) {
    const href = attr(tag, "href");
    if (href && /^tel:/i.test(href.trim())) {
      let n = href.trim().slice(4);
      try {
        n = decodeURIComponent(n);
      } catch {
        /* keep it as written */
      }
      const t = clean(n, 40);
      if (t && /\d{7,}/.test(t.replace(/\D/g, ""))) return t;
    }
  }
  return null;
}

/** Everything one page publishes about the business, structured data first. Pure: tested with fixtures. */
export function extractSite(html: string, pageUrl: string): SiteDetails {
  const ld = fromJsonLd(html, pageUrl);
  const md = fromMicrodata(html);
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? null;
  let website: string | null = null;
  try {
    website = new URL(pageUrl).origin;
  } catch {
    website = null;
  }
  return {
    name: ld.name ?? titleName(meta(html, "og:site_name")) ?? titleName(meta(html, "og:title")) ?? titleName(title),
    address: ld.address ?? md.address ?? null,
    phone: ld.phone ?? md.phone ?? telLink(html),
    website,
    type: ld.type ?? null,
    description: ld.description ?? clean(meta(html, "description"), 400) ?? clean(meta(html, "og:description"), 400),
    image: ld.image ?? httpsUrl(meta(html, "og:image"), pageUrl) ?? httpsUrl(linkHref(html, /apple-touch-icon/i), pageUrl) ?? httpsUrl(linkHref(html, /(^|\s)icon(\s|$)/i), pageUrl),
  };
}

/** A same-site contact or about page linked from the homepage, if there is one. */
export function contactLink(html: string, pageUrl: string): string | null {
  const host = new URL(pageUrl).hostname;
  for (const tag of tags(html, "a")) {
    const href = attr(tag, "href");
    if (!href) continue;
    try {
      const u = new URL(decodeEntities(href), pageUrl);
      if (u.hostname === host && /^https?:$/.test(u.protocol) && /^\/(contact|about)(-us)?\/?$/i.test(u.pathname)) return `${u.origin}${u.pathname}`;
    } catch {
      /* not a link */
    }
  }
  return null;
}

// ---- reading a site --------------------------------------------------------------------------------------

/** The address the visitor typed, as a homepage: "smithbakery.com" is read as https://smithbakery.com/. */
export function siteAddress(input: unknown): URL | null {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return null;
  if (/^https?:\/\/[^/]*@/i.test(raw)) return null;
  return homepage(raw);
}

export type PageRead = { ok: true; url: string; html: string } | { ok: false; reason: "blocked" | "unresolved" | "network" | "too-many-redirects" | "not-html" | "status" };
export type SiteDeps = { fetch?: typeof fetch; lookup?: Lookup };

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array(await res.arrayBuffer()).slice(0, max);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = value.slice(0, Math.max(0, max - size));
    parts.push(take);
    size += take.length;
    if (size >= max) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** GET one HTML page, following up to 3 redirects by hand so each hop passes the guard. */
export async function readPage(start: string, deps: SiteDeps = {}): Promise<PageRead> {
  const doFetch = deps.fetch ?? pinnedFetch(deps.lookup);
  let url: URL;
  try {
    url = new URL(start);
  } catch {
    return { ok: false, reason: "blocked" };
  }
  for (let hop = 0; hop <= SITE_LIMITS.maxRedirects; hop++) {
    const checked = await guard(url, deps.lookup);
    if (checked !== "ok") return { ok: false, reason: checked };
    let res: Response;
    try {
      res = await doFetch(url.href, {
        redirect: "manual",
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9" },
        signal: AbortSignal.timeout(SITE_LIMITS.timeoutMs),
      });
    } catch {
      return { ok: false, reason: "network" };
    }
    const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (to) {
      await res.body?.cancel().catch(() => {});
      try {
        url = new URL(to, url);
      } catch {
        return { ok: false, reason: "blocked" };
      }
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, reason: "status" };
    }
    if (!/text\/html|application\/xhtml\+xml/i.test(res.headers.get("content-type") ?? "")) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, reason: "not-html" };
    }
    try {
      const bytes = await readCapped(res, SITE_LIMITS.maxBytes);
      return { ok: true, url: url.href, html: decodeBody(bytes, SITE_LIMITS.maxBytes).text };
    } catch {
      return { ok: false, reason: "network" };
    }
  }
  return { ok: false, reason: "too-many-redirects" };
}

export type SiteOutcome = { ok: true; details: SiteDetails } | { ok: false; error: "blocked" | "unreadable" };

/** The homepage's details, topped up from one contact or about page when it lacks an address or phone. */
export async function readSite(home: URL, deps: SiteDeps = {}): Promise<SiteOutcome> {
  const first = await readPage(home.href, deps);
  if (!first.ok) return { ok: false, error: first.reason === "blocked" ? "blocked" : "unreadable" };
  const details = extractSite(first.html, first.url);
  if (!details.address || !details.phone) {
    const next = contactLink(first.html, first.url);
    if (next) {
      const second = await readPage(next, deps);
      if (second.ok) {
        const more = extractSite(second.html, second.url);
        for (const k of ["address", "phone", "type", "description", "image", "name"] as const) details[k] ??= more[k];
      }
    }
  }
  return { ok: true, details };
}
