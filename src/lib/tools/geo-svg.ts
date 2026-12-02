/**
 * Server-side SVG maps built from the real Census shapes in public/tools/geo/<county fips>.json
 * (ZIP Code areas and the county outline, from TIGERweb; see scripts/tool-data/zip-shapes.py).
 * Used at build time for the tools' explainer and report maps, so no map is ever drawn by hand.
 */
import fs from "node:fs";
import path from "node:path";
import { frameFor, pathOf, type Frame } from "./local-seo-checks/zips";

export type GeoZipShape = { zip: string; name: string; county: string; center: [number, number]; rings: number[][] };
export type GeoCounty = { source?: string; county: { fips: string; name: string; rings: number[][] }; zips: GeoZipShape[] };

const GEO_DIR = path.join(process.cwd(), "public", "tools", "geo");

export function readCountyGeo(fips: string): GeoCounty | null {
  if (!/^\d{3}$/.test(fips)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(GEO_DIR, `${fips}.json`), "utf8")) as GeoCounty;
  } catch {
    return null;
  }
}

export function allCountyGeo(): GeoCounty[] {
  return fs
    .readdirSync(GEO_DIR)
    .filter((f) => /^\d{3}\.json$/.test(f))
    .sort()
    .map((f) => readCountyGeo(f.slice(0, 3)))
    .filter((g): g is GeoCounty => g !== null);
}

export type ZipMapShape = { zip: string; name: string; d: string; x: number; y: number };
export type ZipMap = { width: number; height: number; county: string; zips: ZipMapShape[] };

/** Paths for a county's ZIP Code areas and outline, fitted to `width`. */
export function zipMap(geo: GeoCounty, width = 700): ZipMap {
  const f: Frame = frameFor([...geo.zips.flatMap((z) => z.rings), ...geo.county.rings], width);
  return {
    width,
    height: f.height,
    county: pathOf(geo.county.rings, f),
    zips: geo.zips.map((z) => ({ zip: z.zip, name: z.name, d: pathOf(z.rings, f), x: f.x(z.center[1]), y: f.y(z.center[0]) })),
  };
}

export type StateMapShape = { fips: string; name: string; d: string };
/** Paths for every Maryland county, fitted to `width`. */
export function stateMap(width = 760): { width: number; height: number; counties: StateMapShape[] } {
  const all = allCountyGeo();
  const f = frameFor(all.flatMap((g) => g.county.rings), width);
  return { width, height: f.height, counties: all.map((g) => ({ fips: g.county.fips, name: g.county.name, d: pathOf(g.county.rings, f) })) };
}

/** Maryland's thinned county outlines for the locator (public/tools/geo/state.json, state-outline.py). */
export function readStateOutline(): import("./map-labels").StateOutline {
  return JSON.parse(fs.readFileSync(path.join(GEO_DIR, "state.json"), "utf8"));
}
