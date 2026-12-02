/**
 * Browser script of the Google Post Generator page (src/layouts/components/tools/local-post-drafts/Tool.astro):
 * the listing lookup, one post panel per KINDS entry (drawn from the same list on the server), the
 * preview, copy and email. Every per-type difference comes from POSTS in ./compose.
 */
import { copyText, loadCounty, readProps } from "../client";
import { formatNumber } from "../format";
import { bindListingPicker, listingZip, type ListingDetails } from "../listing";
import { saveLead } from "../lead";
import { fill, tradePlural } from "../text";
import { KINDS, POSTS, composeDrafts, familyOf, headOf, ideasFor, isEmail, isLodging, mailtoPosts, placeOf, postText, previewWhen, rangeText, type Button, type ComposeInput, type ComposeTemplates, type Family, type Kind, type PostOut, type ReadyIdea } from "./compose";
import { charCount } from "./posts";

type Copy = Record<string, string>;
type Props = { copy: Copy; kinds: Record<Kind, { label: string; hint: string }>; templates: ComposeTemplates; source: { sourceName: string; sourceDate: string }; names: Record<string, string>; steps: string[] };

const CHECK = "M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm45.66,85.66-56,56a8,8,0,0,1-11.32,0l-24-24a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32Z";
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });

export function setupPostDrafts(root: HTMLElement): void {
  if (root.dataset.lpdReady) return;
  root.dataset.lpdReady = "1";
  const { copy: c, kinds, templates, source, names, steps } = readProps<Props>(root, "lpd");
  const $ = <T extends HTMLElement>(sel: string, scope: ParentNode = root) => scope.querySelector<T>(sel);
  const $$ = <T extends HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const nn = (n: number) => formatNumber(n) ?? String(n);

  const title = $<HTMLElement>("[data-lpd-title]")!;
  const form = $<HTMLFormElement>("[data-lpd-form]")!;
  const write = $<HTMLButtonElement>("[data-lpd-write]")!;
  const status = $<HTMLElement>("[data-lpd-status]")!;
  const notYours = $<HTMLButtonElement>("[data-lpd-not-yours]")!;
  const afterHint = $<HTMLElement>("[data-lpd-after-hint]")!;
  const notListed = $<HTMLElement>("[data-lpd-not-listed]")!;
  const heroGrid = $<HTMLElement>("[data-lpd-hero-grid]")!;
  const heroSide = $<HTMLElement>("[data-lpd-hero-side]")!;
  const chooseSec = $<HTMLElement>("[data-lpd-choose-sec]")!;
  const results = $<HTMLElement>("[data-lpd-results]")!;
  const emailSec = $<HTMLElement>("[data-lpd-email-sec]")!;
  const figures = $<HTMLElement>("[data-lpd-figures]")!;
  const listingEl = $<HTMLElement>("[data-tool-listing]")!;
  const listingInput = listingEl.querySelector<HTMLInputElement>("[data-listing-input]")!;
  const listBox = listingEl.querySelector<HTMLElement>("[data-listing-list]");
  /** One post type's panel, and a part of it; field() is null where the type has no such field. */
  const panel = (k: Kind) => $<HTMLElement>(`[data-lpd-panel="${k}"]`)!;
  const part = <T extends HTMLElement>(k: Kind, sel: string) => $<T>(sel, panel(k))!;
  const text = (k: Kind) => part<HTMLTextAreaElement>(k, "[data-lpd-text]");
  const field = (k: Kind, name: string) => $<HTMLInputElement>(`[data-lpd-field="${name}"]`, panel(k));
  const value = (k: Kind, name: string) => field(k, name)?.value.trim() ?? "";

  const setMarked = (el: HTMLElement, v: string, mark: string) => {
    const i = mark ? v.indexOf(mark) : -1;
    if (i < 0) return void (el.textContent = v);
    const m = document.createElement("mark");
    m.textContent = mark;
    el.replaceChildren(v.slice(0, i), m, v.slice(i + mark.length));
  };
  const BUTTON: Record<Button, string> = { call: c.btnCall, book: c.btnBook, order: c.btnOrder, learn: c.btnLearn };
  const NOTE: Record<Button, string> = { call: c.noteCall, book: c.noteBook, order: c.noteOrder, learn: c.noteLearn };

  /* ---------- the listing ---------- */
  const pickedBox = listingEl.querySelector<HTMLElement>("[data-listing-picked]");
  const pickedName = listingEl.querySelector<HTMLElement>("[data-listing-picked-name]");
  const pickedAddr = Object.assign(document.createElement("span"), { className: "rd-picked-addr" });
  if (pickedBox) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 256 256");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", CHECK);
    p.setAttribute("fill", "currentColor");
    svg.append(p);
    pickedBox.prepend(svg);
  }
  let notListedTimer: ReturnType<typeof setTimeout> | undefined;
  listingInput.addEventListener("input", () => {
    clearTimeout(notListedTimer);
    notListed.hidden = true;
    notListedTimer = setTimeout(() => {
      const noMatch = !listBox || listBox.hidden || listBox.children.length === 0;
      notListed.hidden = !(noMatch && notYours.hidden && listingInput.value.trim().length >= 3);
    }, 5000);
  });

  let business = "";
  let details: ListingDetails | null = null;
  let turn = 0;
  const picker = bindListingPicker(listingEl, {
    onPick: (choice) => {
      clearTimeout(notListedTimer);
      notListed.hidden = true;
      business = choice.name;
      setMarked(title, fill(c.formTitlePicked, { business: choice.name }), choice.name);
      write.textContent = fill(c.writePicked, { business: choice.name });
      afterHint.hidden = true;
      heroSide.hidden = true;
      heroGrid.classList.add("is-picked");
      notYours.hidden = false;
      pickedAddr.textContent = choice.detail;
      if (pickedName) {
        pickedName.textContent = choice.name;
        pickedName.append(pickedAddr);
      }
      picker.setError("");
    },
    onDetails: (d) => {
      details = d;
      if (d?.address) pickedAddr.textContent = d.address;
    },
    onClear: () => {
      business = "";
      details = null;
      turn++;
      setMarked(title, c.formTitle, c.formMark);
      write.textContent = c.writeButton;
      afterHint.hidden = false;
      heroSide.hidden = false;
      heroGrid.classList.remove("is-picked");
      notYours.hidden = true;
      chooseSec.hidden = true;
      results.hidden = true;
      emailSec.hidden = true;
    },
  });
  notYours.addEventListener("click", () => {
    picker.clear();
    picker.focus();
  });

  /* ---------- writing the post ---------- */
  let family: Family = "local";
  let active: Kind = KINDS[0];
  let input: ComposeInput | null = null;
  const ideas = Object.fromEntries(KINDS.map((k) => [k, [] as ReadyIdea[]])) as Record<Kind, ReadyIdea[]>;
  const picked = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;

  /** A post type's idea buttons, plus "Write your own", with idea `at` pressed; tapping one fills that post. */
  function showIdeas(k: Kind, at = 0): void {
    const box = part(k, "[data-lpd-ideas]");
    const own = { label: c.writeOwn, title: "", text: "" };
    picked[k] = at;
    box.replaceChildren(
      ...[...ideas[k], own].map((idea, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "rd-opt";
        b.textContent = idea.label;
        b.setAttribute("aria-pressed", String(i === at));
        b.addEventListener("click", () => {
          picked[k] = i;
          box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
          use(k, idea);
          if (idea === own) (field(k, "title") ?? text(k)).focus();
        });
        return b;
      }),
    );
  }
  function use(k: Kind, idea: ReadyIdea): void {
    text(k).value = idea.text;
    const t = field(k, "title");
    if (t) t.value = idea.title;
    render(k);
  }

  async function writePost(): Promise<void> {
    const my = ++turn;
    write.setAttribute("aria-disabled", "true");
    status.textContent = c.writing;
    const d = details;
    family = familyOf(d?.primaryType, d?.category);
    const zip = await listingZip(d);
    let figureText = "";
    let place = { zip: zip ?? "", homes: null as never };
    let area = { name: "", homes: null as never };
    if (zip && d?.countyFips) {
      try {
        const data = await loadCounty(d.countyFips);
        const z = data.zips.find((x) => x.zip === zip);
        if (z) place = z as never;
        area = data.county as never;
        figureText = fill(c.figureLine, source);
      } catch {
        figureText = c.dataError;
      }
    }
    if (my !== turn) return;
    const town = zip ? (names[zip] ?? null) : null;
    input = { zip: zip ?? "", town, county: (area as { name: string }).name, place, area, family, label: d?.category ?? null, primaryType: d?.primaryType ?? null, website: d?.website ?? null, address: d?.address ?? null };
    for (const k of KINDS) ideas[k] = ideasFor(k, input, templates);
    // The note names the Census source when the post states a figure, and says so when the ZIP Code has none.
    if (zip && figureText && !composeDrafts(input, templates).update.figure) figureText = fill(c.noFigure, { zip });
    figures.textContent = figureText;

    const label = (d?.category ?? "").trim();
    const townName = town ?? "";
    $<HTMLElement>("[data-lpd-choose-lead]")!.textContent = label && townName ? fill(c.chooseLead, { trade: label.toLowerCase(), town: townName }) : c.chooseLeadPlain;
    const trades = tradePlural(label) ?? c.ideasTradeFallback;

    const photo = fill(c.photoSpot, { town: town ?? zip ?? "" });
    $$("[data-pv]").forEach((pv) => {
      if (!pv.dataset.pv) return;
      pv.querySelector("[data-pv-business]")!.textContent = business;
      pv.querySelector("[data-pv-initial]")!.textContent = business.trim().charAt(0).toUpperCase();
      pv.querySelector("[data-pv-photo]")!.textContent = photo;
    });

    const today = new Date();
    const where = placeOf(d?.address) || fill(templates.placeFallback, { town: town ?? fill(templates.townFallback, { zip: zip ?? "" }) });
    const whereNote = placeOf(d?.address) ? c.whereNote : fill(c.whereFallbackNote, { place: where });
    const lodging = isLodging(d?.primaryType, d?.category);
    for (const k of KINDS) {
      panel(k).querySelectorAll<HTMLInputElement>("[data-lpd-field]").forEach((f) => (f.value = ""));
      const dates = POSTS[k].dates?.defaults(today);
      if (dates) {
        field(k, "start")!.value = dates.start;
        field(k, "end")!.value = dates.end;
      }
      const w = field(k, "where");
      if (w) w.value = where;
      const note = $<HTMLElement>('[data-lpd-note="where"]', panel(k));
      if (note) note.textContent = whereNote;
      const blocked = lodging && !POSTS[k].lodging;
      $<HTMLElement>("[data-lpd-blocked]", panel(k))?.toggleAttribute("hidden", !blocked);
      part(k, "[data-lpd-fields]").hidden = blocked;
      part(k, "[data-lpd-ideas-hint]").textContent = fill(kinds[k].hint, { trades });
      showIdeas(k);
      if (ideas[k][0]) use(k, ideas[k][0]);
    }

    chooseSec.hidden = false;
    results.hidden = false;
    emailSec.hidden = false;
    status.textContent = "";
    write.removeAttribute("aria-disabled");
    show(KINDS[0]);
    const h = $<HTMLElement>("#lpd-choose-h")!;
    reveal(h);
    h.focus({ preventScroll: true });
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (write.getAttribute("aria-disabled") === "true") return;
    if (!picker.choice) {
      picker.setError(c.businessRequired);
      picker.focus();
      return;
    }
    void writePost();
  });

  /* ---------- each post: preview, count, button, copy text ---------- */
  const buttonOf = (k: Kind): Button | null => POSTS[k].button?.(family, details?.website) ?? null;
  function out(k: Kind): PostOut {
    const b = buttonOf(k);
    const code = value(k, "coupon");
    const terms = value(k, "terms");
    return {
      kind: kinds[k].label,
      title: value(k, "title"),
      when: POSTS[k].dates ? rangeText(value(k, "start"), value(k, "end"), c.rangeLine) : undefined,
      coupon: code ? fill(c.couponLine, { code }) : undefined,
      terms: terms ? fill(c.termsLine, { terms }) : undefined,
      text: text(k).value,
      button: b ? fill(c.suggestedButton, { button: BUTTON[b] }) : undefined,
    };
  }
  function render(k: Kind): void {
    const pv = $<HTMLElement>(`[data-pv="${k}"]`)!;
    const o = out(k);
    const titleEl = pv.querySelector<HTMLElement>("[data-pv-title]")!;
    const { head, body } = POSTS[k].title ? { head: o.title ?? "", body: o.text } : headOf(o.text);
    titleEl.textContent = head;
    titleEl.hidden = !head;
    pv.querySelector<HTMLElement>("[data-pv-text]")!.textContent = body;
    const when = pv.querySelector<HTMLElement>("[data-pv-when]")!;
    const shown = previewWhen(k, { start: value(k, "start"), end: value(k, "end") }, { endsLine: c.endsLine, rangeLine: c.rangeLine });
    when.hidden = !shown;
    when.querySelector("[data-pv-when-t]")!.textContent = shown;
    const b = buttonOf(k);
    if (b) {
      pv.querySelector<HTMLElement>("[data-pv-button]")!.textContent = BUTTON[b];
      part(k, "[data-lpd-suggest]").textContent = fill(c.suggestedButton, { button: BUTTON[b] });
      part(k, "[data-lpd-btn-note]").textContent = NOTE[b];
    }
    part(k, "[data-lpd-count]").textContent = fill(c.countLine, { count: nn(charCount(o.text)) });
  }
  /**
   * The place is a value of the ideas, like the town: a new place fills them again, and the post's
   * text with them while it is still the idea as written. Text the owner has edited is left as it is.
   */
  function movePlace(k: Kind, where: string): void {
    if (!input) return;
    const was = ideas[k][picked[k]];
    ideas[k] = ideasFor(k, { ...input, address: where }, templates);
    showIdeas(k, picked[k]);
    const now = ideas[k][picked[k]];
    if (was && now && text(k).value === was.text) text(k).value = now.text;
  }
  for (const k of KINDS) {
    const w = field(k, "where");
    w?.addEventListener("input", () => movePlace(k, w.value));
    panel(k).querySelectorAll("[data-lpd-field], [data-lpd-text]").forEach((el) => el.addEventListener("input", () => render(k)));
  }

  /* ---------- which post: one at a time, each keeps its edits ---------- */
  function show(k: Kind): void {
    active = k;
    $$<HTMLButtonElement>("[data-lpd-choose]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lpdChoose === k)));
    for (const x of KINDS) panel(x).hidden = x !== k;
  }
  $$<HTMLButtonElement>("[data-lpd-choose]").forEach((b) =>
    b.addEventListener("click", () => {
      show(b.dataset.lpdChoose as Kind);
      reveal(part(active, "[data-lpd-post-h]"));
    }),
  );

  /* ---------- copy and email ---------- */
  const copyTo = async (v: string, msg: HTMLElement, ok: string) => void (msg.textContent = (await copyText(v)) ? ok : c.copyFailed);
  for (const k of KINDS) part(k, "[data-lpd-copy]").addEventListener("click", () => void copyTo(postText(out(k)), part(k, "[data-lpd-copied]"), c.copied));
  const postAndSteps = () => [postText(out(active)), [c.emailStepsHeading, ...steps.map((s, i) => `${i + 1}. ${s}`)].join("\n")].join("\n\n");
  $<HTMLButtonElement>("[data-lpd-copy-all]")!.addEventListener("click", () => void copyTo(postAndSteps(), $<HTMLElement>('[data-lpd-copied="all"]')!, c.copiedAll));
  const emailForm = $<HTMLFormElement>("[data-lpd-email-form]")!;
  const emailInput = $<HTMLInputElement>("[data-lpd-email]")!;
  const emailErr = $<HTMLElement>("[data-lpd-email-err]")!;
  emailForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!isEmail(emailInput.value)) {
      emailErr.textContent = c.emailError;
      emailInput.setAttribute("aria-invalid", "true");
      emailInput.focus();
      return;
    }
    emailErr.textContent = "";
    emailInput.removeAttribute("aria-invalid");
    // Save the email once (so Maryland Insights can follow up), then open the visitor's email app.
    const leadLine = $<HTMLElement>("[data-lpd-lead]")!;
    const submit = emailForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    submit.disabled = true;
    void saveLead("google-post-generator", emailInput.value, business).then((r) => {
      leadLine.textContent = r === "saved" ? c.leadSaved : c.leadFailed;
      leadLine.hidden = false;
      submit.disabled = false;
    });
    window.location.href = mailtoPosts(emailInput.value, fill(c.emailSubject, { business: business || c.exampleBusiness }), postAndSteps());
  });
}
