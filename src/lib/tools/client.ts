/**
 * Browser helpers for tool <script>s: load one county's data on demand, follow the CountyPicker,
 * read props a component embedded, update the shared StatRow, BarList and ToolStatus markup, and build
 * table cells, field errors and clipboard copies the same way in every tool.
 * Imports only types and pure modules, so a tool's script never bundles the data files.
 *
 * Scripts run with Astro's client router, so start them from "astro:page-load":
 *   document.addEventListener("astro:page-load", () => { const root = document.querySelector("[data-my-tool]"); ... });
 */
import type { CountyPayload } from "./county";
import { fill, type Values } from "./text";
import { barRows, type BarItem, type ToolState } from "./view";

export type { CountyPayload, CountyZip } from "./county";

const FIPS = /^\d{3}$/;
const cache = new Map<string, Promise<CountyPayload>>();

/**
 * One county's data from /tools/data/<fips>.json, fetched once per page view however many
 * times it is asked for. A failed load is forgotten, so the next call tries again.
 */
export function loadCounty(fips: string): Promise<CountyPayload> {
  if (!FIPS.test(fips)) return Promise.reject(new Error(`Not a county FIPS code: ${fips}`));
  let read = cache.get(fips);
  if (!read) {
    read = fetch(`/tools/data/${fips}.json`, { headers: { Accept: "application/json" } }).then((res) => {
      if (!res.ok) throw new Error(`County data ${fips}: HTTP ${res.status}`);
      return res.json() as Promise<CountyPayload>;
    });
    cache.set(fips, read);
    read.catch(() => cache.get(fips) === read && cache.delete(fips));
  }
  return read;
}

/** Forget loaded counties (tests). */
export const clearCountyCache = () => cache.clear();

/** The event CountyPicker dispatches (bubbling) when the visitor picks a county. */
export const COUNTY_EVENT = "tool:county";
export type CountyEvent = CustomEvent<{ fips: string }>;

/** The county a shared link asks for (?county=<fips>), if the picker offers it. */
export function askedCounty(select: HTMLSelectElement, href: string = globalThis.location?.href ?? ""): string | null {
  let asked: string | null = null;
  try {
    asked = new URL(href).searchParams.get("county");
  } catch {
    return null;
  }
  return asked && FIPS.test(asked) && Array.from(select.options).some((o) => o.value === asked) ? asked : null;
}

/** What watchCounty returns: call it to stop listening. `forget()` lets the same county through again. */
export type CountyWatch = (() => void) & {
  /** Forget the last county passed, so the next pick of the same county (or a retry) is handled again. */
  forget(): void;
  /** Pass this county to the handler again now, even if it was the last one passed. */
  repeat(fips: string): void;
};

/**
 * Call `handler` with the picked county now and on every change. Looks for a CountyPicker
 * inside `scope` (the tool's root). The first call already honours a shared ?county= link, and
 * the same county is never passed twice in a row (until `forget()`), so the order in which this and
 * CountyPicker's own script start does not matter. Returns a function that stops listening.
 */
export function watchCounty(scope: ParentNode & EventTarget, handler: (fips: string) => void): CountyWatch {
  const select = scope.querySelector<HTMLSelectElement>("[data-tool-county] select");
  let last: string | null = null;
  const pass = (fips: string) => {
    if (!FIPS.test(fips) || fips === last) return;
    last = fips;
    handler(fips);
  };
  if (select) pass(askedCounty(select) ?? select.value);
  const listener = (e: Event) => {
    const fips = (e as CountyEvent).detail?.fips;
    if (typeof fips === "string") pass(fips);
  };
  scope.addEventListener(COUNTY_EVENT, listener);
  const stop = () => scope.removeEventListener(COUNTY_EVENT, listener);
  return Object.assign(stop, {
    forget() {
      last = null;
    },
    repeat(fips: string) {
      last = null;
      pass(fips);
    },
  });
}

/**
 * Wraps a loader so only the answer to the latest request is delivered: an earlier county
 * that answers late resolves to null instead of overwriting the one the visitor picked since.
 */
export function latestOnly<A, T>(load: (arg: A) => Promise<T>): (arg: A) => Promise<T | null> {
  let turn = 0;
  return async (arg) => {
    const mine = ++turn;
    try {
      const value = await load(arg);
      return mine === turn ? value : null;
    } catch (error) {
      if (mine === turn) throw error;
      return null;
    }
  };
}

export type CountyDataOptions = {
  /** Gets the picked county's data; never called with a superseded county. */
  onData: (data: CountyPayload) => void;
  /** A ToolStatus element: shows "loading" then hides, or "error". Its copy may use {county} (the county's name). */
  status?: HTMLElement | null;
  /** Called instead of (or as well as) the status error, with the failure. */
  onError?: (error: unknown, fips: string) => void;
  /** The loader (tests); defaults to loadCounty. */
  load?: (fips: string) => Promise<CountyPayload>;
};

/** What watchCountyData returns: call it to stop listening; `retry()` loads the current county again. */
export type CountyDataWatch = (() => void) & {
  /** Load the county shown now again (after an error, say from a "try again" button). */
  retry(): void;
};

/**
 * The usual tool wiring: follow the CountyPicker in `scope`, load each picked county once,
 * show loading and error states, and hand only the latest county's data to `onData`.
 * After a failed load, picking the same county again (or calling `retry()`) tries again; a tool
 * needs no retry logic of its own.
 */
export function watchCountyData(scope: ParentNode & EventTarget, { onData, status, onError, load = loadCounty }: CountyDataOptions): CountyDataWatch {
  const latest = latestOnly(load);
  const select = scope.querySelector<HTMLSelectElement>("[data-tool-county] select");
  const nameOf = (fips: string) => Array.from(select?.options ?? []).find((o) => o.value === fips)?.textContent?.trim() ?? fips;
  let current: string | null = null;
  const fetchCounty = (fips: string) => {
    current = fips;
    const values = { county: nameOf(fips) };
    setStatus(status ?? null, "loading", values);
    latest(fips).then(
      (data) => {
        if (!data) return;
        setStatus(status ?? null, "idle");
        onData(data);
      },
      (error: unknown) => {
        // Let the same county through again: a re-pick (or retry) is a new attempt, not a repeat.
        watch.forget();
        setStatus(status ?? null, "error", values);
        onError?.(error, fips);
      },
    );
  };
  const watch = watchCounty(scope, fetchCounty);
  const stop = () => watch();
  return Object.assign(stop, {
    retry() {
      const fips = current ?? (select ? (askedCounty(select) ?? select.value) : null);
      if (fips) watch.repeat(fips);
    },
  });
}

/** Props a component embedded with <ToolProps name="..." value={...} /> inside `scope`. */
export function readProps<T>(scope: ParentNode, name: string): T {
  const el = scope.querySelector<HTMLScriptElement>(`script[type="application/json"][data-tool-props="${name}"]`);
  if (!el?.textContent) throw new Error(`No embedded props named "${name}".`);
  return JSON.parse(el.textContent) as T;
}

/**
 * Show a ToolStatus state; its words come from the component's data attributes (Sanity copy).
 * The element stays in the accessibility tree in every state (CSS hides the box while idle or
 * loading), so changing its text is announced. Loading also sets aria-busy on the nearest
 * [aria-busy] ancestor, which dims the figures being replaced.
 */
export function setStatus(el: HTMLElement | null, state: ToolState, values: Values = {}, message?: string): void {
  if (!el) return;
  // `message` (Sanity copy, a template) replaces the component's words for this one change, say a
  // specific error ("rate limited") instead of the generic one; the component's own copy is kept.
  const template = state === "idle" ? "" : (message ?? el.dataset[`msg${state[0].toUpperCase()}${state.slice(1)}`] ?? "");
  el.dataset.state = template ? state : "idle";
  el.textContent = template ? fill(template, values) : "";
  el.closest<HTMLElement>("[aria-busy]")?.setAttribute("aria-busy", String(state === "loading"));
}

/** Set one StatRow value by key; null shows the row's missing copy. */
export function setStat(root: ParentNode, key: string, value: string | null): void {
  const dd = root.querySelector<HTMLElement>(`[data-stat="${key}"] dd.tl-v`);
  if (!dd) return;
  const missing = dd.closest<HTMLElement>("[data-tool-stats]")?.dataset.missing ?? "";
  dd.textContent = value ?? missing;
  dd.classList.toggle("tl-none", value === null);
}

/** Set one StatRow label (its <dt>) by key, for a label that depends on a choice (a trade, a county). */
export function setStatLabel(root: ParentNode, key: string, label: string): void {
  const dt = root.querySelector<HTMLElement>(`[data-stat="${key}"] dt`);
  if (dt) dt.textContent = label;
}

/** Set, replace or (with null) remove one StatRow note by key, the same markup StatRow renders. */
export function setStatNote(root: ParentNode, key: string, note: string | null): void {
  const row = root.querySelector<HTMLElement>(`[data-stat="${key}"]`);
  if (!row) return;
  let dd = row.querySelector<HTMLElement>("dd.tl-note");
  if (note === null || note === "") {
    dd?.remove();
    return;
  }
  if (!dd) {
    dd = document.createElement("dd");
    dd.className = "tl-note";
    row.append(dd);
  }
  dd.textContent = note;
}

/** Redraw a BarList in place with the same markup the server renders. */
export function renderBars(list: HTMLElement | null, items: readonly BarItem[], max?: number): void {
  if (!list) return;
  const missing = list.dataset.missing ?? "";
  list.replaceChildren(
    ...barRows(items, max).map((row) => {
      const li = document.createElement("li");
      const label = document.createElement(row.href ? "a" : "span");
      label.className = "tl-bar-l";
      label.textContent = row.label;
      if (row.href && label instanceof HTMLAnchorElement) label.href = row.href;
      const value = document.createElement("span");
      value.className = row.display === null ? "tl-bar-v tl-none" : "tl-bar-v";
      value.textContent = row.display ?? missing;
      const track = document.createElement("span");
      track.className = "tl-bar-t";
      track.setAttribute("aria-hidden", "true");
      const fillEl = document.createElement("span");
      fillEl.style.setProperty("--w", String(row.width));
      track.append(fillEl);
      li.append(label, value, track);
      return li;
    }),
  );
}

export type CellOptions = {
  /** Shown (and styled .tl-none) when the text is null: the table's "no estimate" words. */
  missing?: string;
  /** Right-aligned figures (.tl-num). */
  num?: boolean;
  /** Styles filled words as no-figure too (.tl-none), say "Loading" or "Not checked". */
  none?: boolean;
  /** The column name a stacked table shows before the value (data-label, tools.css .tl-table-stack). */
  label?: string;
  /** Classes of the tool's own, before the shared ones. */
  className?: string;
  /** "th" makes a row header (scope="row"). */
  tag?: "td" | "th";
};

/** One table cell for a row a script builds, the same markup the tools render on the server. */
export function cell(text: string | null, { missing = "", num = false, none = false, label, className, tag = "td" }: CellOptions = {}): HTMLTableCellElement {
  const el = document.createElement(tag);
  if (tag === "th") el.scope = "row";
  el.textContent = text ?? missing;
  const classes = [className, num ? "tl-num" : "", none || text === null ? "tl-none" : ""].filter(Boolean);
  if (classes.length) el.className = classes.join(" ");
  if (label !== undefined) el.dataset.label = label;
  return el;
}

/**
 * Show or clear a field's error: `text` in `errEl` (a .tl-err the field's aria-describedby names) and
 * aria-invalid on the field, which tools.css outlines. Empty text clears both.
 */
export function setFieldError(input: HTMLElement, errEl: HTMLElement | null, text: string): void {
  if (errEl) errEl.textContent = text;
  if (text) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

/** Put text on the clipboard. False when the browser refuses (no permission, no clipboard, an insecure page). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A tool route's error codes (src/lib/tools/http.ts), plus "network" when no answer came back at all. */
export type FetchCode = "bad-request" | "not-found" | "rate-limited" | "upstream-failed" | "not-configured" | "network";
const ROUTE_CODES = new Set(["bad-request", "not-found", "rate-limited", "upstream-failed", "not-configured"]);

/**
 * GET a tool route's JSON. A failure carries the route's own code from its body; an answer with no
 * code (a host's 504 HTML page, a 200 that is not a JSON object) is "upstream-failed"; only a request
 * that got no answer is "network".
 */
export async function getJson(url: string, { fetch: doFetch = (...a: Parameters<typeof fetch>) => globalThis.fetch(...a) }: { fetch?: typeof fetch } = {}): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; code: FetchCode; status: number }> {
  let res: Response;
  try {
    res = await doFetch(url, { headers: { Accept: "application/json" } });
  } catch {
    return { ok: false, code: "network", status: 0 };
  }
  const body: unknown = await res.json().catch(() => null);
  const isObject = !!body && typeof body === "object" && !Array.isArray(body);
  if (res.ok) return isObject ? { ok: true, body: body as Record<string, unknown> } : { ok: false, code: "upstream-failed", status: res.status };
  const code = isObject ? (body as { error?: unknown }).error : undefined;
  if (typeof code === "string" && ROUTE_CODES.has(code)) return { ok: false, code: code as FetchCode, status: res.status };
  return { ok: false, code: res.status === 429 ? "rate-limited" : "upstream-failed", status: res.status };
}
