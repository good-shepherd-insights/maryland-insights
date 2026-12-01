/**
 * Browser side of the tools' real maps: the same titled map as the build-time ZipMap component
 * (src/layouts/components/tools/shared/ZipMap.astro): a county's Census ZIP Code shapes
 * (public/tools/geo/<fips>.json), the place's name with a small Maryland locator
 * (public/tools/geo/state.json), each ZIP Code filled with a CSS colour, postal town names, optional
 * tags and an optional labelled pin. Labels are placed by src/lib/tools/map-labels.ts.
 */
import { frameFor, geoPath, pathOf, readGeo, type GeoFile } from "./local-seo-checks/zips";
import { STATE_PATH, locator, placeLabels, placeTitle, titleCase, type MapLabel, type PinIn, type StateOutline, type TagIn } from "./map-labels";

const SVGNS = "http://www.w3.org/2000/svg";
const PIN = "M128,16a88.1,88.1,0,0,0-88,88c0,75.3,80,132.17,83.41,134.55a8,8,0,0,0,9.18,0C136,236.17,216,179.3,216,104A88.1,88.1,0,0,0,128,16Zm0,56a32,32,0,1,1-32,32A32,32,0,0,1,128,72Z";

export type ZipMapDraw = {
  fills: Readonly<Record<string, string>>;
  /** Short tags by ZIP Code; the town is added after each ("#3 Jefferson"). */
  labels?: Readonly<Record<string, string>>;
  /** Tags with their own words, in place of `labels`. */
  tags?: TagIn[];
  pin?: PinIn | null;
  label: string;
  title?: string;
  width?: number;
  off?: string;
};

const geoCache = new Map<string, Promise<GeoFile | null>>();
let stateCache: Promise<StateOutline | null> | null = null;

/** A county's map file, fetched once per page. */
export function loadGeo(fips: string): Promise<GeoFile | null> {
  let p = geoCache.get(fips);
  if (!p) {
    p = fetch(geoPath(fips))
      .then((r) => (r.ok ? r.json() : null))
      .then(readGeo)
      .catch(() => null);
    geoCache.set(fips, p);
  }
  return p;
}

/** Maryland's county outlines for the locator, fetched once per page. */
export function loadState(): Promise<StateOutline | null> {
  stateCache ??= fetch(STATE_PATH)
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => (b && Array.isArray(b.counties) ? (b as StateOutline) : null))
    .catch(() => null);
  return stateCache;
}

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

/** The labels layer, as MapLabels.astro renders it. */
export function labelLayer(labels: readonly MapLabel[]): HTMLDivElement {
  const layer = document.createElement("div");
  layer.className = "zl-layer";
  layer.setAttribute("aria-hidden", "true");
  for (const l of labels) {
    const span = document.createElement("span");
    span.className = ["zl", `zl-${l.kind}`, l.tone ?? "", l.wide ? "is-w" : "", l.narrow ? "is-n" : "", l.shortNarrow ? "is-sn" : "", l.shortWide ? "is-sw" : ""].filter(Boolean).join(" ");
    span.style.left = `${l.x.toFixed(2)}%`;
    span.style.top = `${l.y.toFixed(2)}%`;
    span.style.setProperty("--nx", `${l.nx.toFixed(2)}%`);
    span.style.setProperty("--ny", `${l.ny.toFixed(2)}%`);
    span.append(Object.assign(document.createElement("b"), { textContent: l.text }));
    if (l.short) span.append(Object.assign(document.createElement("i"), { textContent: l.short }));
    layer.append(span);
  }
  return layer;
}

/** The title row: the place's name and the Maryland locator with the county marked. */
export function mapHead(title: string, state: StateOutline | null, fips: string, pinName: string | null = null): HTMLElement {
  const head = document.createElement("figcaption");
  head.className = "zmap-head";
  const name = Object.assign(document.createElement("span"), { className: "zmap-name" });
  name.append(Object.assign(document.createElement("span"), { className: "zmap-title", textContent: title }));
  if (pinName) {
    // The pin's key, so a phone map with no room for the name on the map still says whose pin it is.
    const key = Object.assign(document.createElement("span"), { className: "zmap-pin" });
    const icon = svg("svg", { viewBox: "0 0 256 256", "aria-hidden": "true" });
    icon.append(svg("path", { d: PIN }));
    key.append(icon, pinName);
    name.append(key);
  }
  head.append(name);
  if (state) {
    const loc = locator(state, fips);
    const s = svg("svg", { class: "zmap-loc", viewBox: `0 0 ${loc.width} ${loc.height}`, "aria-hidden": "true" });
    for (const c of loc.counties) s.append(svg("path", { d: c.d, ...(c.on ? { class: "is-on" } : {}) }));
    head.append(s);
  }
  return head;
}

/** The whole titled map for a county, as the build-time ZipMap draws it. */
export function zipMapFigure(geo: GeoFile, state: StateOutline | null, { fills, labels = {}, tags, pin = null, label, title, width = 700, off = "var(--zmap-off, var(--sand))" }: ZipMapDraw): HTMLElement {
  const frame = frameFor([...geo.zips.flatMap((z) => z.rings), ...geo.county.rings], width);
  const map = svg("svg", { viewBox: `0 0 ${frame.width} ${frame.height}`, class: "zmap", role: "img", "aria-label": label });
  for (const z of geo.zips) {
    const fill = fills[z.zip];
    map.append(svg("path", { d: pathOf(z.rings, frame), "fill-rule": "evenodd", "stroke-width": "1.2", "stroke-linejoin": "round", style: `fill:${fill ?? off};stroke:${fill ? "var(--ink)" : "var(--white)"}` }));
  }
  map.append(svg("path", { d: pathOf(geo.county.rings, frame), "stroke-width": "2.4", "stroke-dasharray": "7 5", style: "fill:none;stroke:var(--ink)" }));
  if (pin) {
    const g = svg("g", { transform: `translate(${(frame.x(pin.lng) - 15).toFixed(1)},${(frame.y(pin.lat) - 30).toFixed(1)}) scale(0.117)` });
    g.append(svg("path", { d: PIN, "stroke-width": "14", style: "fill:var(--red);stroke:var(--white)" }));
    map.append(g);
  }
  const townOf = (zip: string) => {
    const n = geo.zips.find((z) => z.zip === zip)?.name;
    return n ? titleCase(n) : "";
  };
  const allTags = tags ?? Object.entries(labels).map(([zip, text]) => ({ zip, text: [text, townOf(zip)].filter(Boolean).join(" "), short: text }));
  const box = document.createElement("div");
  box.className = "zmap-box";
  box.append(map, labelLayer(placeLabels(geo, frame, { tags: allTags, pin })));
  const fig = document.createElement("figure");
  fig.className = "zmap-fig";
  fig.append(mapHead(title ?? placeTitle(geo.county.name), state, geo.county.fips, pin?.name ?? null), box);
  return fig;
}

/** @deprecated The bare SVG, kept for callers that draw their own frame; use zipMapFigure. */
export function zipMapSvg(geo: GeoFile, opts: ZipMapDraw): SVGSVGElement {
  return zipMapFigure(geo, null, opts).querySelector("svg.zmap") as SVGSVGElement;
}
