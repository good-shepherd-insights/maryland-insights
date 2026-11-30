/**
 * The Maryland outlet directory behind the local PR tool (tool: local-pr-angles): which outlets cover a
 * county and the exact channel each publishes for news, community items, people news, events and letters.
 * The data is ./outlets.json, built only from the November 2026 outlet research; nothing here adds an
 * address. Pure and browser-safe: the component embeds the directory and its script routes with it.
 */
import { fill } from "../text";
import directory from "./outlets.json";

/** Where an outlet takes a kind of item (its own pipes, as its contact page names them). */
export const CHANNEL_TYPES = ["newsTip", "pressRelease", "businessDesk", "community", "people", "calendar", "letters"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

/** How far the research got: own page with 2025-26 activity, own contact page only, or neither. */
export const STATUSES = ["confirmed", "contactPage", "unverified"] as const;
export type Status = (typeof STATUSES)[number];

export const SCOPES = ["local", "regional", "statewide"] as const;
export type Scope = (typeof SCOPES)[number];
export const KINDS = ["paper", "digital", "tv", "business", "patch"] as const;
export type Kind = (typeof KINDS)[number];

export type Channel = {
  type: ChannelType;
  /** What the outlet calls it, or what it is for. */
  label: string;
  email?: string;
  url?: string;
  /** A named reporter or editor, when the outlet names one. */
  person?: string;
  /** The outlet's stated rules for this channel, quoted where it gave them. */
  rules?: string[];
};

export type Outlet = {
  id: string;
  name: string;
  kind: Kind;
  scope: Scope;
  covers: string;
  /** County FIPS codes (Baltimore City is 510). */
  counties: string[];
  status: Status;
  /** Year and month the channel was last checked: "2026-11". */
  lastChecked: string;
  /** The page the channel was read from. */
  sourceUrl: string;
  /** Rules that apply to every channel (deadlines). */
  rules?: string[];
  notes?: string;
  channels: Channel[];
};

export type Directory = { lastChecked: string; thin: string[]; outlets: Outlet[] };

export const outletDirectory = directory as unknown as Directory;

/** The kinds of item the tool sends, and the outlet pipes each one goes to, best first. */
export const ROUTES = ["news", "community", "people", "calendar"] as const;
export type Route = (typeof ROUTES)[number];
/**
 * The outlet pipes each kind of item goes to, as tiers: an outlet is listed with the first tier it has
 * any channel in, its channels in the tier's order. A people or calendar item falls back to a
 * community pipe only at an outlet with no pipe of its own.
 */
export const ROUTE_CHANNELS: Record<Route, readonly (readonly ChannelType[])[]> = {
  // News goes to a person: the business reporter first, then the news desk, then the release inbox.
  news: [["businessDesk", "newsTip", "pressRelease"]],
  community: [["community"]],
  people: [["people"], ["community"]],
  calendar: [["calendar"], ["community"]],
};

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** True for an https URL with a host. */
export function isHttps(href: string | undefined): boolean {
  if (!href) return false;
  try {
    const u = new URL(href);
    return u.protocol === "https:" && u.hostname !== "";
  } catch {
    return false;
  }
}
export const isEmail = (s: string | undefined) => !!s && EMAIL.test(s);

/** Every problem with the directory, as readable lines. Empty when it is usable. */
export function directoryProblems(d: Directory, countyFips: readonly string[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  if (!MONTH.test(d.lastChecked)) out.push(`lastChecked "${d.lastChecked}" must be YYYY-MM`);
  for (const f of d.thin) if (!countyFips.includes(f)) out.push(`thin county "${f}" is not a Maryland county`);
  for (const o of d.outlets) {
    const at = `outlet "${o.id}"`;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.id)) out.push(`${at}: id must be lowercase words joined by hyphens`);
    if (ids.has(o.id)) out.push(`${at}: id appears twice`);
    ids.add(o.id);
    if (!o.name?.trim() || !o.covers?.trim()) out.push(`${at}: needs a name and what it covers`);
    if (!(KINDS as readonly string[]).includes(o.kind)) out.push(`${at}: unknown kind "${o.kind}"`);
    if (!(SCOPES as readonly string[]).includes(o.scope)) out.push(`${at}: unknown scope "${o.scope}"`);
    if (!(STATUSES as readonly string[]).includes(o.status)) out.push(`${at}: unknown status "${o.status}"`);
    if (!MONTH.test(o.lastChecked)) out.push(`${at}: lastChecked "${o.lastChecked}" must be YYYY-MM`);
    if (!isHttps(o.sourceUrl)) out.push(`${at}: sourceUrl must be an https URL`);
    if (!o.counties?.length) out.push(`${at}: covers no county`);
    for (const f of o.counties ?? []) if (!countyFips.includes(f)) out.push(`${at}: "${f}" is not a Maryland county`);
    if (new Set(o.counties).size !== o.counties.length) out.push(`${at}: a county is listed twice`);
    if (!o.channels?.length) out.push(`${at}: has no channel`);
    o.channels?.forEach((c, i) => {
      const where = `${at} channel ${i + 1}`;
      if (!(CHANNEL_TYPES as readonly string[]).includes(c.type)) out.push(`${where}: unknown type "${c.type}"`);
      if (!c.label?.trim()) out.push(`${where}: needs a label`);
      const hasEmail = c.email !== undefined;
      const hasUrl = c.url !== undefined;
      if (hasEmail === hasUrl) out.push(`${where}: needs exactly one of email or url`);
      if (hasEmail && !isEmail(c.email)) out.push(`${where}: "${c.email}" is not an email address`);
      if (hasUrl && !isHttps(c.url)) out.push(`${where}: "${c.url}" is not an https URL`);
    });
  }
  return out;
}

const SCOPE_ORDER: Record<Scope, number> = { local: 0, regional: 1, statewide: 2 };
const STATUS_ORDER: Record<Status, number> = { confirmed: 0, contactPage: 1, unverified: 2 };

export type Match = { outlet: Outlet; channels: Channel[] };

/**
 * The outlets covering a county that publish a channel for this kind of item, local first, then
 * regional, then statewide; within each, the best-verified first. Each comes with its channels for
 * the route, in the route's order (a people item falls back to a community channel, and so on).
 */
export function outletsFor(fips: string, route: Route, d: Directory = outletDirectory): Match[] {
  const pick = (o: Outlet): Channel[] => {
    for (const tier of ROUTE_CHANNELS[route]) {
      const found = tier.flatMap((t) => o.channels.filter((c) => c.type === t));
      if (found.length) return found;
    }
    return [];
  };
  return d.outlets
    .filter((o) => o.counties.includes(fips))
    .map((o) => ({ outlet: o, channels: pick(o) }))
    .filter((m) => m.channels.length > 0)
    .sort((a, b) => SCOPE_ORDER[a.outlet.scope] - SCOPE_ORDER[b.outlet.scope] || STATUS_ORDER[a.outlet.status] - STATUS_ORDER[b.outlet.status] || a.outlet.name.localeCompare(b.outlet.name));
}

/** Counties where the 2024 University of Maryland study and Poynter found little local news. */
export const isThin = (fips: string, d: Directory = outletDirectory) => d.thin.includes(fips);

/** The address to show and link: a mailto for an email, the URL for a form or page. */
export function channelHref(c: Channel): string {
  return c.email ? `mailto:${c.email}` : (c.url ?? "");
}
export const channelAddress = (c: Channel): string => c.email ?? c.url ?? "";

// ---- the outlet table ------------------------------------------------------------------------------

export type RowLabels = {
  status: Record<Status, string>;
  channel: Record<ChannelType, string>;
  /** Template with {status} and {date}. */
  checkedOn: string;
};
export type ChannelView = { type: string; label: string; address: string; href: string; person: string | null; rules: string[] };
export type RowView = {
  id: string;
  name: string;
  covers: string;
  kind: Kind;
  /** The channels for the item being sent, best first; the first is where it goes. */
  send: ChannelView[];
  /** Every other channel the outlet publishes (letters, other kinds of item). */
  other: ChannelView[];
  rules: string[];
  notes: string | null;
  checked: string;
  status: Status;
  /** True when the channel could not be confirmed: show the plain warning. */
  warn: boolean;
  sourceUrl: string;
};

/** One outlet as the table shows it, the same on the server and in the browser. */
export function rowView(m: Match, labels: RowLabels, month: (yyyyMm: string) => string): RowView {
  const view = (c: Channel): ChannelView => ({
    type: labels.channel[c.type], label: c.label, address: channelAddress(c), href: channelHref(c), person: c.person ?? null, rules: c.rules ?? [],
  });
  const o = m.outlet;
  return {
    id: o.id, name: o.name, covers: o.covers, kind: o.kind,
    send: m.channels.map(view),
    other: o.channels.filter((c) => !m.channels.includes(c)).map(view),
    rules: o.rules ?? [],
    notes: o.notes ?? null,
    checked: fill(labels.checkedOn, { status: labels.status[o.status], date: month(o.lastChecked) }),
    status: o.status,
    warn: o.status === "unverified",
    sourceUrl: o.sourceUrl,
  };
}
