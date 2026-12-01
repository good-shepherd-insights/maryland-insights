/**
 * Browser side of the tools' real maps: a county's Census ZIP Code shapes (public/tools/geo/<fips>.json,
 * read with readGeo) drawn as an SVG, each ZIP Code filled with a CSS colour and, if given, a small tag
 * at its centre. The same picture as the build-time ZipMap component, so a map redrawn in the browser
 * matches the one the page was built with.
 */
import { frameFor, geoPath, pathOf, readGeo, type GeoFile } from "./local-seo-checks/zips";

const SVGNS = "http://www.w3.org/2000/svg";

export type ZipMapDraw = {
  fills: Readonly<Record<string, string>>;
  labels?: Readonly<Record<string, string>>;
  label: string;
  width?: number;
  /** Colour of ZIP Codes not in `fills`. */
  off?: string;
};

const geoCache = new Map<string, Promise<GeoFile | null>>();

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

/** The SVG for a county's ZIP Codes (those mostly in it), as the build-time ZipMap draws it. */
export function zipMapSvg(geo: GeoFile, { fills, labels = {}, label, width = 700, off = "var(--zmap-off, var(--sand))" }: ZipMapDraw): SVGSVGElement {
  const shapes = geo.zips;
  const frame = frameFor([...shapes.flatMap((z) => z.rings), ...geo.county.rings], width);
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${frame.width} ${frame.height}`);
  svg.setAttribute("class", "zmap");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  const tags: SVGGElement[] = [];
  for (const z of shapes) {
    const fill = fills[z.zip];
    const path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", pathOf(z.rings, frame));
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("stroke-width", "1.2");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("style", `fill:${fill ?? off};stroke:${fill ? "var(--ink)" : "var(--white)"}`);
    svg.append(path);
    const text = labels[z.zip];
    if (text && z.center?.length === 2) {
      const x = frame.x(z.center[1]);
      const y = frame.y(z.center[0]);
      const w = 10 + 8.2 * text.length;
      const g = document.createElementNS(SVGNS, "g");
      const rect = document.createElementNS(SVGNS, "rect");
      rect.setAttribute("x", (x - w / 2).toFixed(1));
      rect.setAttribute("y", (y - 12).toFixed(1));
      rect.setAttribute("width", w.toFixed(1));
      rect.setAttribute("height", "24");
      rect.setAttribute("stroke-width", "1.5");
      rect.setAttribute("style", "fill:var(--white);stroke:var(--ink)");
      const t = document.createElementNS(SVGNS, "text");
      t.setAttribute("x", x.toFixed(1));
      t.setAttribute("y", (y + 5).toFixed(1));
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-size", "13");
      t.setAttribute("font-weight", "700");
      t.setAttribute("style", "fill:var(--ink)");
      t.textContent = text;
      g.append(rect, t);
      tags.push(g);
    }
  }
  const county = document.createElementNS(SVGNS, "path");
  county.setAttribute("d", pathOf(geo.county.rings, frame));
  county.setAttribute("stroke-width", "2.4");
  county.setAttribute("stroke-dasharray", "7 5");
  county.setAttribute("style", "fill:none;stroke:var(--ink)");
  svg.append(county, ...tags);
  return svg;
}
