import { afterEach, describe, expect, it, vi } from "vitest";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import ListingPicker from "../../src/layouts/components/tools/shared/ListingPicker.astro";
import {
  LISTING_LIMITS,
  LookupError,
  bindListingPicker,
  failureOf,
  failureText,
  listingLookup,
  newSessionToken,
  nextActive,
  normalizeQuery,
  readDetails,
  readSuggestions,
  type ListingCopy,
  type ListingLookup,
} from "../../src/lib/tools/listing";

const COPY: ListingCopy = { searching: "Searching…", none: "Nothing found.", error: "Search failed.", picked: "Picked: {name}", unavailable: "Off.", rateLimited: "Slow down.", detailsError: "No details." };
const SESSION = /^[A-Za-z0-9_-]{16,64}$/; // business-lookup.ts SESSION_PATTERN

type Call = { url: string; body: Record<string, unknown> };
function fakeFetch(answer: (body: Record<string, unknown>) => { status?: number; json?: unknown; text?: string } | Error) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push({ url, body });
    const a = answer(body);
    if (a instanceof Error) throw a;
    const status = a.status ?? 200;
    return new Response(a.text ?? JSON.stringify(a.json ?? null), { status, headers: { "Content-Type": a.text ? "text/html" : "application/json" } });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

describe("listing lookup (network side)", () => {
  it("normalizes queries as the endpoint reads them", () => {
    expect(normalizeQuery("  Joe’s\u0007  Plumbing \n Laurel ")).toBe("Joe’s Plumbing Laurel");
    expect(normalizeQuery("x".repeat(200))).toHaveLength(LISTING_LIMITS.maxChars);
  });
  it("makes session tokens the endpoint accepts, with or without randomUUID", () => {
    expect(newSessionToken()).toMatch(SESSION);
    const noUuid = { getRandomValues: <T extends ArrayBufferView | null>(a: T) => crypto.getRandomValues(a as any) as T };
    expect(newSessionToken(noUuid as any)).toMatch(/^[0-9a-f]{32}$/);
    expect(newSessionToken(null)).toBeNull();
  });
  it("maps endpoint statuses to failures", () => {
    expect([429, 503, 422, 400, 502, 500].map(failureOf)).toEqual(["rate-limited", "not-configured", "not-business", "failed", "failed", "failed"]);
    expect(failureText("not-configured", COPY)).toBe("Off.");
    expect(failureText("rate-limited", COPY)).toBe("Slow down.");
    expect(failureText("rate-limited", { ...COPY, rateLimited: undefined })).toBe("Search failed.");
    expect(failureText("failed", COPY)).toBe("Search failed.");
  });
  it("keeps only well-formed suggestions and details", () => {
    expect(readSuggestions([{ placeId: "p1", name: "A", detail: "Laurel, MD" }, { placeId: "p2", name: "B" }, { name: "no id" }, null, "x"])).toEqual([
      { placeId: "p1", name: "A", detail: "Laurel, MD" },
      { placeId: "p2", name: "B", detail: "" },
    ]);
    expect(readSuggestions({ error: "x" })).toEqual([]);
    expect(readDetails({ placeId: "p", website: "https://a.test", rating: 4.5, reviewCount: "9" })).toMatchObject({ placeId: "p", website: "https://a.test", rating: 4.5, reviewCount: null, county: null });
    expect(readDetails([])).toBeNull();
  });
  it("sends one session token with every autocomplete call of a search and ends it with the details call", async () => {
    const { fn, calls } = fakeFetch((b) => (b.mode === "autocomplete" ? { json: [{ placeId: "place-1234567", name: "Acme", detail: "Laurel" }] } : { json: { placeId: "place-canonical", website: "https://acme.test" } }));
    let n = 0;
    const lookup = listingLookup({ fetch: fn, token: () => `token-${++n}-abcdefghijklmnop` });
    expect(lookup.session).toBeNull();
    await lookup.search("acm");
    await lookup.search("acme");
    await lookup.search("acme pl");
    const first = calls[0].body.session;
    expect(first).toMatch(SESSION);
    expect(calls.slice(0, 3).map((c) => c.body.session)).toEqual([first, first, first]);
    expect(calls.map((c) => c.url)).toEqual(Array(3).fill("/api/business-lookup"));
    const d = await lookup.details("place-1234567");
    expect(calls[3].body).toEqual({ mode: "details", placeId: "place-1234567", session: first });
    expect(d.placeId).toBe("place-canonical");
    expect(lookup.session).toBeNull();
    await lookup.search("next search");
    expect(calls[4].body.session).toMatch(SESSION);
    expect(calls[4].body.session).not.toBe(first);
    lookup.reset();
    await lookup.search("after reset");
    expect(calls[5].body.session).not.toBe(calls[4].body.session);
  });
  it("never sends a short query or a malformed token", async () => {
    const { fn, calls } = fakeFetch((b) => ({ json: b.mode === "details" ? {} : [] }));
    const lookup = listingLookup({ fetch: fn, token: () => "bad token!" });
    expect(await lookup.search("  a \n ")).toEqual([]);
    expect(calls).toHaveLength(0);
    await lookup.search("abc");
    expect(calls[0].body).toEqual({ mode: "autocomplete", query: "abc" });
    await lookup.details("p-1234567890");
    expect(calls[1].body).toEqual({ mode: "details", placeId: "p-1234567890" });
  });
  it("turns statuses, network errors and non-JSON answers into LookupErrors", async () => {
    const cases: Array<[ReturnType<Parameters<typeof fakeFetch>[0]>, string]> = [
      [{ status: 429, json: { error: "rate-limited" } }, "rate-limited"],
      [{ status: 503, json: { error: "not-configured" } }, "not-configured"],
      [{ status: 504, text: "<html>Gateway timeout</html>" }, "failed"],
      [{ status: 200, text: "<html>not json</html>" }, "failed"],
      [new TypeError("Failed to fetch"), "failed"],
    ];
    for (const [answer, failure] of cases) {
      const { fn } = fakeFetch(() => answer);
      const err = await listingLookup({ fetch: fn }).search("acme").catch((e) => e);
      expect(err).toBeInstanceOf(LookupError);
      expect(err.failure).toBe(failure);
    }
    const { fn } = fakeFetch(() => ({ status: 422, json: { error: "not-business" } }));
    expect((await listingLookup({ fetch: fn }).details("p-1234567890").catch((e) => e)).failure).toBe("not-business");
  });
  it("moves through the listbox with arrows, Home and End, wrapping at the ends", () => {
    expect(nextActive("ArrowDown", -1, 3)).toBe(0);
    expect(nextActive("ArrowDown", 2, 3)).toBe(0);
    expect(nextActive("ArrowUp", -1, 3)).toBe(2);
    expect(nextActive("ArrowUp", 0, 3)).toBe(2);
    expect(nextActive("ArrowUp", 2, 3)).toBe(1);
    expect(nextActive("Home", 2, 3)).toBe(0);
    expect(nextActive("End", 0, 3)).toBe(2);
    expect(nextActive("ArrowDown", -1, 0)).toBeUndefined();
    expect(nextActive("a", 0, 3)).toBeUndefined();
  });
});

/* ---------- a small DOM, enough for the picker's wiring ---------- */

class FakeEl extends EventTarget {
  children: FakeEl[] = [];
  attrs = new Map<string, string>();
  hidden = false;
  value = "";
  textContent = "";
  className = "";
  id = "";
  focused = false;
  constructor(readonly tag: string, readonly sel: string[] = []) {
    super();
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  append(...nodes: FakeEl[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeEl[]) {
    this.children = nodes;
  }
  focus() {
    this.focused = true;
  }
  click() {
    this.dispatchEvent(new Event("click"));
  }
}
function pickerDom(withChange = true) {
  const els: Record<string, FakeEl> = {
    "[data-listing-input]": new FakeEl("input"),
    "[data-listing-list]": Object.assign(new FakeEl("ul"), { id: "x-list", hidden: true }),
    "[data-listing-msg]": new FakeEl("p"),
    "[data-listing-err]": new FakeEl("p"),
    "[data-listing-picked]": Object.assign(new FakeEl("div"), { hidden: true }),
    "[data-listing-picked-name]": new FakeEl("p"),
    'script[type="application/json"][data-tool-props="listing"]': Object.assign(new FakeEl("script"), { textContent: JSON.stringify(COPY) }),
  };
  if (withChange) els["[data-listing-change]"] = new FakeEl("button");
  const wrap = { querySelector: (s: string) => els[s] ?? null } as unknown as HTMLElement;
  const key = (k: string) => {
    const e = new Event("keydown", { cancelable: true }) as Event & { key: string };
    Object.defineProperty(e, "key", { value: k });
    els["[data-listing-input]"].dispatchEvent(e);
    return e.defaultPrevented;
  };
  const type = (v: string) => {
    els["[data-listing-input]"].value = v;
    els["[data-listing-input]"].dispatchEvent(new Event("input"));
  };
  return { wrap, els, input: els["[data-listing-input]"], list: els["[data-listing-list]"], msg: els["[data-listing-msg]"], key, type };
}
function stubLookup(results: Record<string, Array<{ placeId: string; name: string; detail: string }>> = {}) {
  const searches: string[] = [];
  const details: string[] = [];
  let resets = 0;
  let detailsAnswer: () => Promise<any> = async () => ({ placeId: null, name: null, address: null, county: null, website: "https://acme.test", rating: null, reviewCount: null });
  const lookup: ListingLookup = {
    search: async (q) => (searches.push(q), results[q] ?? []),
    details: (id) => (details.push(id), detailsAnswer()),
    reset: () => void resets++,
    session: null,
  };
  return { lookup, searches, details, resets: () => resets, setDetails: (f: () => Promise<any>) => (detailsAnswer = f) };
}

describe("bindListingPicker", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const ACME = [
    { placeId: "acme-1234567", name: "Acme Plumbing", detail: "Laurel, MD" },
    { placeId: "acme-7654321", name: "Acme Roofing", detail: "Bowie, MD" },
  ];

  it("debounces the search, shows matches, and picks with the keyboard (aria-activedescendant)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: (t: string) => new FakeEl(t) });
    const dom = pickerDom();
    const stub = stubLookup({ "acme pl": ACME });
    const picks: string[] = [];
    const got: Array<string | null> = [];
    const picker = bindListingPicker(dom.wrap, { lookup: stub.lookup, onPick: (c) => picks.push(c.placeId), onDetails: (d) => got.push(d?.website ?? null) });
    dom.type("ac");
    dom.type("acme");
    dom.type("acme pl");
    await vi.advanceTimersByTimeAsync(LISTING_LIMITS.delayMs + 5);
    expect(stub.searches).toEqual(["acme pl"]); // one call after the last keystroke
    expect(dom.list.hidden).toBe(false);
    expect(dom.input.getAttribute("aria-expanded")).toBe("true");
    expect(dom.list.children.map((li) => [li.id, li.getAttribute("role")])).toEqual([["x-list-opt-0", "option"], ["x-list-opt-1", "option"]]);
    expect(dom.msg.textContent).toBe("");
    expect(dom.key("ArrowDown")).toBe(true);
    expect(dom.key("ArrowDown")).toBe(true);
    expect(dom.input.getAttribute("aria-activedescendant")).toBe("x-list-opt-1");
    expect(dom.list.children[1].getAttribute("aria-selected")).toBe("true");
    expect(dom.key("Enter")).toBe(true); // picks, and does not submit the form
    expect(picker.choice?.placeId).toBe("acme-7654321");
    expect(dom.input.value).toBe("Acme Roofing");
    expect(dom.list.hidden).toBe(true);
    expect(dom.input.getAttribute("aria-expanded")).toBe("false");
    expect(dom.input.getAttribute("aria-activedescendant")).toBeNull();
    expect(dom.els["[data-listing-picked]"].hidden).toBe(false);
    expect(dom.els["[data-listing-picked-name]"].textContent).toBe("Picked: Acme Roofing, Bowie, MD");
    await vi.advanceTimersByTimeAsync(0);
    expect(stub.details).toEqual(["acme-7654321"]); // the details call ends the session
    expect(picks).toEqual(["acme-7654321"]);
    expect(got).toEqual(["https://acme.test"]);
    expect(picker.details?.website).toBe("https://acme.test");
    expect(dom.key("Enter")).toBe(false); // with the list closed, Enter submits as usual
  });

  it("Escape closes the list; typing again undoes a pick; change empties the field", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: (t: string) => new FakeEl(t) });
    const dom = pickerDom();
    const stub = stubLookup({ acme: ACME });
    let cleared = 0;
    const picker = bindListingPicker(dom.wrap, { lookup: stub.lookup, onClear: () => cleared++ });
    dom.type("acme");
    await vi.advanceTimersByTimeAsync(LISTING_LIMITS.delayMs);
    expect(dom.key("Escape")).toBe(true);
    expect(dom.list.hidden).toBe(true);
    expect(dom.key("Escape")).toBe(false);
    dom.key("ArrowDown"); // reopens
    expect(dom.list.hidden).toBe(false);
    dom.list.children[0].click();
    expect(picker.choice?.name).toBe("Acme Plumbing");
    dom.type("acme");
    expect(picker.choice).toBeNull();
    expect(cleared).toBe(1);
    dom.list.children[0].click();
    dom.els["[data-listing-change]"].click();
    expect(picker.choice).toBeNull();
    expect(dom.input.value).toBe("");
    expect(dom.input.focused).toBe(true);
    expect(stub.resets()).toBe(1);
    expect(cleared).toBe(2);
  });

  it("says when nothing matches, when the search fails, and ignores answers to an older query", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: (t: string) => new FakeEl(t) });
    const dom = pickerDom(false);
    let release: (v: any) => void = () => {};
    const lookup: ListingLookup = {
      search: (q) => (q === "slow" ? new Promise((r) => (release = r)) : q === "boom" ? Promise.reject(new LookupError("rate-limited")) : Promise.resolve([])),
      details: async () => ({ placeId: null, name: null, address: null, county: null, website: null, rating: null, reviewCount: null }),
      reset() {},
      session: null,
    };
    bindListingPicker(dom.wrap, { lookup });
    dom.type("zzzz");
    await vi.advanceTimersByTimeAsync(LISTING_LIMITS.delayMs);
    expect(dom.msg.textContent).toBe("Nothing found.");
    dom.type("boom");
    await vi.advanceTimersByTimeAsync(LISTING_LIMITS.delayMs);
    expect(dom.msg.textContent).toBe("Slow down.");
    dom.type("slow");
    await vi.advanceTimersByTimeAsync(LISTING_LIMITS.delayMs);
    expect(dom.msg.textContent).toBe("Searching…");
    dom.type("ab"); // too short: clears, and the slow answer must not reopen the list
    release(ACME);
    await vi.advanceTimersByTimeAsync(0);
    expect(dom.list.hidden).toBe(true);
    expect(dom.msg.textContent).toBe("");
  });

  it("keeps the pick when its details fail, and says so", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: (t: string) => new FakeEl(t) });
    const dom = pickerDom();
    const stub = stubLookup({ acme: ACME });
    stub.setDetails(() => Promise.reject(new LookupError("failed")));
    const got: unknown[] = [];
    const picker = bindListingPicker(dom.wrap, { lookup: stub.lookup, onDetails: (d) => got.push(d) });
    dom.type("acme");
    await vi.advanceTimersByTimeAsync(LISTING_LIMITS.delayMs);
    dom.list.children[0].click();
    await vi.advanceTimersByTimeAsync(0);
    expect(picker.choice?.placeId).toBe("acme-1234567");
    expect(got).toEqual([null]);
    expect(dom.msg.textContent).toBe("No details.");
    picker.setError("Pick one.");
    expect(dom.els["[data-listing-err]"].textContent).toBe("Pick one.");
    expect(dom.input.getAttribute("aria-invalid")).toBe("true");
    picker.setError("");
    expect(dom.input.getAttribute("aria-invalid")).toBeNull();
  });
});

describe("ListingPicker component", () => {
  const render = async (props: Record<string, unknown>) => (await (await AstroContainer.create()).renderToString(ListingPicker, { props })).replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, "");
  it("renders a labelled combobox wired to its listbox, message and error lines", async () => {
    const html = await render({ id: "t-biz", label: "Your listing", hint: "Type a name", listLabel: "Matches", change: "Change", copy: COPY });
    expect(html).toMatch(/<label class="tl-label" for="t-biz">Your listing<\/label>/);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-controls="t-biz-list"');
    expect(html).toMatch(/<ul class="tl-combo-list" id="t-biz-list" role="listbox" aria-label="Matches" hidden/);
    expect(html).toContain('aria-describedby="t-biz-hint t-biz-msg t-biz-picked t-biz-err"');
    expect(html).toContain('role="status"');
    expect(html).toContain("data-listing-change");
    expect(html).toContain('data-tool-props="listing"');
  });
  it("fails the build on missing words or stray tokens", async () => {
    await expect(render({ id: "a", label: "L", listLabel: "M", copy: { ...COPY, none: " " } })).rejects.toThrow(/copy.none is empty/);
    await expect(render({ id: "a", label: "L", listLabel: "M", copy: { ...COPY, picked: "{name} in {town}" } })).rejects.toThrow(/\{town\}/);
    await expect(render({ id: "a", label: "L", listLabel: "M", copy: { ...COPY, error: "Failed {code}" } })).rejects.toThrow(/no \{tokens\}/);
    await expect(render({ id: "1 bad", label: "L", listLabel: "M", copy: COPY })).rejects.toThrow(/usable id/);
  });
});
