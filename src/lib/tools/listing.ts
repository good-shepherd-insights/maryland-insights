/**
 * The shared Google listing picker, browser side: a debounced business search against the site's
 * /api/business-lookup, a keyboard listbox (ArrowUp/ArrowDown, Enter, Escape, Home/End, with
 * aria-activedescendant) and Google billing sessions. Markup and copy: ListingPicker.astro
 * (src/layouts/components/tools/shared/). Start it from a tool's script:
 *
 *   const picker = bindListingPicker(root.querySelector("[data-tool-listing]")!, {
 *     onPick: (choice) => ...,            // the visitor picked a listing
 *     onDetails: (details, choice) => ..., // its details arrived (null when they could not be read)
 *     onClear: () => ...,                  // the pick was undone (typing again, or "change")
 *   });
 *   picker.choice?.placeId                  // at submit
 *
 * Sessions, as business-lookup.ts expects: one random token per search, sent with every
 * autocomplete call of that search and ended by the details call made when the visitor picks.
 * Google then bills the search's autocomplete calls as part of the details call.
 */
import { countyZips, geoPath, pickNearZips, readGeo } from "./local-seo-checks/zips";
import { fill } from "./text";

export const LISTING_ENDPOINT = "/api/business-lookup";
export const LISTING_LIMITS = {
  /** Shortest query the endpoint accepts. */
  minChars: 3,
  /** Longest query the endpoint accepts. */
  maxChars: 80,
  /** Wait after the last keystroke before searching. */
  delayMs: 250,
} as const;

export type ListingChoice = { placeId: string; name: string; detail: string };
/** The fields of a details answer a tool may use; each null when Google gives none. */
export type ListingDetails = {
  placeId: string | null;
  name: string | null;
  address: string | null;
  county: string | null;
  website: string | null;
  /** The listing's phone number and Google's type label ("Bakery"), as the endpoint returns them. */
  phone?: string | null;
  category?: string | null;
  rating: number | null;
  reviewCount: number | null;
  /** The listing's Maryland ZIP Code (from its address) and county FIPS, and its map point; null when unknown. */
  zip?: string | null;
  countyFips?: string | null;
  location?: { lat: number; lng: number } | null;
  /** True when the listing hides its address and shows service areas instead. */
  serviceAreaOnly?: boolean;
  /** Google's primary type code ("roofing_contractor"), when it gives one. */
  primaryType?: string | null;
};
/** A listing's ZIP Code: from its address, else the ZIP Code area nearest its map point; null when neither is known. */
export async function listingZip(d: ListingDetails | null): Promise<string | null> {
  if (d?.zip) return d.zip;
  if (!d?.countyFips || !d.location) return null;
  try {
    const res = await fetch(geoPath(d.countyFips));
    const geo = res.ok ? readGeo(await res.json()) : null;
    return geo ? (pickNearZips(countyZips(geo), { zip: null, location: d.location }, 1)[0] ?? null) : null;
  } catch {
    return null;
  }
}
/** Why a lookup failed, from the endpoint's status. "not-business" means the place is not a business. */
export type LookupFailure = "rate-limited" | "not-configured" | "not-business" | "failed";

export class LookupError extends Error {
  constructor(readonly failure: LookupFailure) {
    super(`listing lookup: ${failure}`);
  }
}

const CONTROL = /[\u0000-\u001f\u007f]/g;
const SESSION = /^[A-Za-z0-9_-]{16,64}$/;

/** The query as the endpoint reads it: no control characters, single spaces, trimmed, capped. */
export function normalizeQuery(value: string): string {
  return value.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, LISTING_LIMITS.maxChars);
}

/** The failure an endpoint status means. */
export function failureOf(status: number): LookupFailure {
  if (status === 429) return "rate-limited";
  if (status === 503) return "not-configured";
  if (status === 422) return "not-business";
  return "failed";
}

/** A fresh session token (a UUID), or null when the browser cannot make a random one. */
export function newSessionToken(cryptoImpl: (Pick<Crypto, "getRandomValues"> & { randomUUID?: () => string }) | null = globalThis.crypto ?? null): string | null {
  if (!cryptoImpl) return null;
  if (typeof cryptoImpl.randomUUID === "function") return cryptoImpl.randomUUID();
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The suggestions in an autocomplete answer; anything malformed is dropped. */
export function readSuggestions(body: unknown): ListingChoice[] {
  if (!Array.isArray(body)) return [];
  return body
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
    .filter((s) => typeof s.placeId === "string" && s.placeId !== "" && typeof s.name === "string" && s.name !== "")
    .map((s) => ({ placeId: s.placeId as string, name: s.name as string, detail: typeof s.detail === "string" ? s.detail : "" }));
}

function pointOf(v: unknown): { lat: number; lng: number } | null {
  if (!v || typeof v !== "object") return null;
  const { lat, lng } = v as { lat?: unknown; lng?: unknown };
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

/** The details answer, typed; null when it is not an object. */
export function readDetails(body: unknown): ListingDetails | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  return {
    placeId: text(b.placeId),
    name: text(b.name),
    address: text(b.address),
    county: text(b.county),
    website: text(b.website),
    phone: text(b.phone),
    category: text(b.category),
    rating: num(b.rating),
    reviewCount: num(b.reviewCount),
    zip: typeof b.zip === "string" && /^\d{5}$/.test(b.zip) ? b.zip : null,
    countyFips: typeof b.countyFips === "string" && /^\d{3}$/.test(b.countyFips) ? b.countyFips : null,
    location: pointOf(b.location),
    serviceAreaOnly: b.serviceAreaOnly === true,
    primaryType: typeof b.primaryType === "string" && /^[a-z_]{2,60}$/.test(b.primaryType) ? b.primaryType : null,
  };
}

export type ListingLookup = {
  /** Suggestions for a query, within the current search's session (started on the first call). */
  search(query: string): Promise<ListingChoice[]>;
  /** The picked listing's details; ends the session, so the next search starts a new one. */
  details(placeId: string): Promise<ListingDetails>;
  /** Drop the current session without a details call (the visitor gave up on this search). */
  reset(): void;
  /** The current session token, or null between searches. */
  readonly session: string | null;
};

type LookupOptions = { fetch?: typeof fetch; endpoint?: string; token?: () => string | null };

/** The network side of the picker; no DOM, so it is tested on its own. */
export function listingLookup({ fetch: doFetch = (...a) => globalThis.fetch(...a), endpoint = LISTING_ENDPOINT, token = () => newSessionToken() }: LookupOptions = {}): ListingLookup {
  let session: string | null = null;
  const post = async (body: Record<string, unknown>): Promise<unknown> => {
    let res: Response;
    try {
      res = await doFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
    } catch {
      throw new LookupError("failed");
    }
    if (!res.ok) throw new LookupError(failureOf(res.status));
    try {
      return await res.json();
    } catch {
      throw new LookupError("failed");
    }
  };
  const valid = (s: string | null) => (s && SESSION.test(s) ? s : null);
  return {
    async search(query) {
      const q = normalizeQuery(query);
      if (q.length < LISTING_LIMITS.minChars) return [];
      session ??= valid(token());
      return readSuggestions(await post({ mode: "autocomplete", query: q, ...(session ? { session } : {}) }));
    },
    async details(placeId) {
      const ended = session;
      session = null;
      const body = await post({ mode: "details", placeId, ...(ended ? { session: ended } : {}) });
      const details = readDetails(body);
      if (!details) throw new LookupError("failed");
      return details;
    },
    reset() {
      session = null;
    },
    get session() {
      return session;
    },
  };
}

/**
 * The listbox's next active option for a key, or undefined when the key is not the listbox's.
 * -1 means no option is active.
 */
export function nextActive(key: string, active: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  switch (key) {
    case "ArrowDown":
      return active < 0 ? 0 : (active + 1) % count;
    case "ArrowUp":
      return active <= 0 ? count - 1 : active - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}

/** The picker's words, from the tool's Sanity copy (ListingPicker.astro embeds them). */
export type ListingCopy = {
  searching: string;
  none: string;
  error: string;
  /** Template with {name}: the picked listing's name and address line. */
  picked: string;
  unavailable?: string;
  rateLimited?: string;
  detailsError?: string;
};

/** The words for a failed search. */
export function failureText(failure: LookupFailure, t: ListingCopy): string {
  if (failure === "not-configured") return t.unavailable ?? t.error;
  if (failure === "rate-limited") return t.rateLimited ?? t.error;
  return t.error;
}

export type ListingPicker = {
  /** The picked listing, or null. */
  readonly choice: ListingChoice | null;
  /** Its details, once they have arrived. */
  readonly details: ListingDetails | null;
  /** Show (or with "" clear) a field error under the input, and mark it invalid. */
  setError(text: string): void;
  /** Undo the pick and empty the field. */
  clear(): void;
  focus(): void;
  /** Stop listening (tests, page swaps). */
  destroy(): void;
};

export type PickerOptions = {
  onPick?: (choice: ListingChoice) => void;
  onDetails?: (details: ListingDetails | null, choice: ListingChoice) => void;
  onClear?: () => void;
  /** The network side (tests); defaults to listingLookup(). */
  lookup?: ListingLookup;
  delayMs?: number;
};

/** Wire a ListingPicker's markup (the element with data-tool-listing). */
export function bindListingPicker(wrap: HTMLElement, { onPick, onDetails, onClear, lookup = listingLookup(), delayMs = LISTING_LIMITS.delayMs }: PickerOptions = {}): ListingPicker {
  const q = <T extends HTMLElement>(sel: string) => wrap.querySelector<T>(sel);
  const maybeInput = q<HTMLInputElement>("[data-listing-input]");
  const maybeList = q<HTMLUListElement>("[data-listing-list]");
  const msg = q<HTMLElement>("[data-listing-msg]");
  const err = q<HTMLElement>("[data-listing-err]");
  const picked = q<HTMLElement>("[data-listing-picked]");
  const pickedName = q<HTMLElement>("[data-listing-picked-name]");
  const change = q<HTMLButtonElement>("[data-listing-change]");
  const copyEl = q<HTMLScriptElement>('script[type="application/json"][data-tool-props="listing"]');
  if (!maybeInput || !maybeList || !copyEl?.textContent) throw new Error("bindListingPicker: not a ListingPicker.");
  const input: HTMLInputElement = maybeInput;
  const list: HTMLUListElement = maybeList;
  const t = JSON.parse(copyEl.textContent) as ListingCopy;
  const optionId = (i: number) => `${list.id}-opt-${i}`;

  let choice: ListingChoice | null = null;
  let details: ListingDetails | null = null;
  let options: ListingChoice[] = [];
  let active = -1;
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const say = (text: string) => {
    if (msg) msg.textContent = text;
  };
  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };
  const highlight = (i: number) => {
    active = i;
    Array.from(list.children).forEach((li, n) => li.setAttribute("aria-selected", String(n === i)));
    const li = i >= 0 ? list.children[i] : null;
    if (li) {
      input.setAttribute("aria-activedescendant", li.id);
      (li as HTMLElement).scrollIntoView?.({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  const show = (items: ListingChoice[]) => {
    options = items;
    list.replaceChildren(
      ...items.map((s, i) => {
        const li = document.createElement("li");
        li.id = optionId(i);
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", "false");
        const name = document.createElement("span");
        name.textContent = s.name;
        li.append(name);
        if (s.detail) {
          const sub = document.createElement("span");
          sub.className = "tl-combo-sub";
          sub.textContent = s.detail;
          li.append(sub);
        }
        li.addEventListener("mousedown", (e) => e.preventDefault());
        li.addEventListener("click", () => choose(s));
        return li;
      }),
    );
    if (items.length) {
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      highlight(-1);
    } else close();
  };
  const setError = (text: string) => {
    if (err) err.textContent = text;
    if (text) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  const unpick = () => {
    const had = choice !== null;
    choice = null;
    details = null;
    if (picked) picked.hidden = true;
    if (had) onClear?.();
  };

  function choose(s: ListingChoice): void {
    turn++;
    clearTimeout(timer);
    choice = s;
    details = null;
    input.value = s.name;
    if (pickedName) pickedName.textContent = fill(t.picked, { name: [s.name, s.detail].filter(Boolean).join(", ") });
    if (picked) picked.hidden = false;
    close();
    say("");
    setError("");
    onPick?.(s);
    lookup.details(s.placeId).then(
      (d) => {
        if (choice !== s) return;
        if (d.placeId && d.placeId !== s.placeId) choice = s = { ...s, placeId: d.placeId };
        details = d;
        onDetails?.(d, s);
      },
      (e: unknown) => {
        if (choice !== s) return;
        const failure = e instanceof LookupError ? e.failure : "failed";
        if (failure !== "not-business" && t.detailsError) say(t.detailsError);
        onDetails?.(null, s);
      },
    );
  }

  const onInput = () => {
    unpick();
    clearTimeout(timer);
    const mine = ++turn;
    const query = normalizeQuery(input.value);
    if (query.length < LISTING_LIMITS.minChars) {
      close();
      say("");
      return;
    }
    timer = setTimeout(() => {
      if (mine !== turn) return;
      say(t.searching);
      lookup.search(query).then(
        (items) => {
          if (mine !== turn) return;
          show(items);
          say(items.length ? "" : t.none);
        },
        (e: unknown) => {
          if (mine !== turn) return;
          close();
          say(failureText(e instanceof LookupError ? e.failure : "failed", t));
        },
      );
    }, delayMs);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (!list.hidden) {
        e.preventDefault();
        close();
      }
      return;
    }
    if (e.key === "Enter") {
      // Enter picks the highlighted option; otherwise it submits the form as usual.
      if (!list.hidden && active >= 0 && options[active]) {
        e.preventDefault();
        choose(options[active]);
      }
      return;
    }
    if ((e.key === "Home" || e.key === "End") && list.hidden) return;
    const next = nextActive(e.key, active, options.length);
    if (next === undefined) return;
    e.preventDefault();
    if (list.hidden) {
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    highlight(next);
  };
  const onBlur = () => close();
  const onChange = () => {
    clear();
    input.focus();
  };
  function clear(): void {
    turn++;
    clearTimeout(timer);
    unpick();
    input.value = "";
    close();
    say("");
    lookup.reset();
  }

  input.addEventListener("input", onInput);
  input.addEventListener("keydown", onKey);
  input.addEventListener("blur", onBlur);
  change?.addEventListener("click", onChange);

  return {
    get choice() {
      return choice;
    },
    get details() {
      return details;
    },
    setError,
    clear,
    focus: () => input.focus(),
    destroy() {
      clearTimeout(timer);
      input.removeEventListener("input", onInput);
      input.removeEventListener("keydown", onKey);
      input.removeEventListener("blur", onBlur);
      change?.removeEventListener("click", onChange);
    },
  };
}
