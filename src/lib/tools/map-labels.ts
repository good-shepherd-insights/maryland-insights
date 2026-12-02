/**
 * Words on the tools' ZIP Code maps: postal town names at their ZIP Code centres, the tags a map puts on
 * chosen ZIP Codes ("#3 Jefferson"), and the business's name beside its pin. Pure, so the build-time
 * ZipMap component and the browser maps place them the same way.
 *
 * Labels sit over the map as HTML, in percent of its width and height, so they keep a readable size
 * when the map shrinks. Placement is worked out twice, for a wide map (about 600 pixels) and a phone map
 * (about 330 pixels): a label that would cover another at that size is left out there (towns), or
 * shortened to its first word (tags, which always show). Town names give way to tags and to each other
 * by size: the town with the most ZIP Code land first.
 */
import { frameFor, pathOf, type Frame, type GeoFile, type GeoZip } from "./local-seo-checks/zips";

export type LabelKind = "town" | "tag" | "pin";
export type MapLabel = {
  key: string;
  kind: LabelKind;
  text: string;
  /** Shorter words for a crowded phone map (tags only), or null. */
  short: string | null;
  /** Position in percent of the map's width and height, on a wide map and on a phone map. */
  x: number;
  y: number;
  nx: number;
  ny: number;
  /** Shown on a wide map / on a phone map. */
  wide: boolean;
  narrow: boolean;
  /** Show `short` instead of `text`: on a phone map / on a wide map. */
  shortNarrow: boolean;
  shortWide: boolean;
  /** A tag's colour class, passed through (for example a rank band). */
  tone?: string;
};

export type TagIn = { zip: string; text: string; short?: string | null; tone?: string };
export type PinIn = { lat: number; lng: number; name: string };

/**
 * Rank tags from { zip: "1" } labels: "1 Thurmont". A town that holds more than one tagged ZIP Code
 * gets its ZIP Code too ("1 Frederick 21701"), so two tags never read the same.
 */
export function rankTags(labels: Record<string, string>, townOf: (zip: string) => string | null | undefined): TagIn[] {
  const entries = Object.entries(labels);
  const seen = new Map<string, number>();
  for (const [zip] of entries) { const t = townOf(zip); if (t) seen.set(t, (seen.get(t) ?? 0) + 1); }
  return entries.map(([zip, text]) => {
    const town = townOf(zip);
    const place = town ? ((seen.get(town) ?? 0) > 1 ? `${town} ${zip}` : town) : zip;
    return { zip, text: `${text} ${place}`, short: text };
  });
}

type Box = { x: number; y: number; w: number; h: number };
const MODES = [
  { key: "wide", width: 600, char: 7.6, h: 22 },
  { key: "narrow", width: 330, char: 6.9, h: 20 },
] as const;

/** Labels keep this much clear space between them (frame units), so two never sit touching. */
const LABEL_GAP = 4;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + LABEL_GAP && b.x < a.x + a.w + LABEL_GAP && a.y < b.y + b.h + LABEL_GAP && b.y < a.y + a.h + LABEL_GAP;

/** Area of a flat [lng, lat, ...] ring in the frame's units (shoelace). */
function ringArea(r: readonly number[], f: Frame): number {
  let a = 0;
  for (let i = 0; i + 3 < r.length; i += 2) a += f.x(r[i]) * f.y(r[i + 3]) - f.x(r[i + 2]) * f.y(r[i + 1]);
  return Math.abs(a) / 2;
}

/** The county's postal towns: one point per town name (the middle of its ZIP Codes), biggest first. */
export function townsOf(geo: GeoFile, f: Frame): Array<{ name: string; x: number; y: number; size: number; zips: string[] }> {
  const groups = new Map<string, GeoZip[]>();
  for (const z of geo.zips) {
    if (z.county !== geo.county.fips || !z.name || z.center?.length !== 2) continue;
    const list = groups.get(z.name) ?? [];
    list.push(z);
    groups.set(z.name, list);
  }
  return [...groups.entries()]
    .map(([name, zs]) => {
      const size = zs.reduce((s, z) => s + z.rings.reduce((t, r) => t + ringArea(r, f), 0), 0);
      // The biggest ZIP Code of the town holds the label, so it sits inside the town's land.
      const main = [...zs].sort((a, b) => b.rings.reduce((t, r) => t + ringArea(r, f), 0) - a.rings.reduce((t, r) => t + ringArea(r, f), 0))[0];
      return { name: titleCase(name), x: f.x((main.center as number[])[1]), y: f.y((main.center as number[])[0]), size, zips: zs.map((z) => z.zip) };
    })
    .sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
}

/** GeoNames spells some towns in capitals or with "Of"; show them as people write them. */
export function titleCase(name: string): string {
  const words = name.toLowerCase().split(/(\s+|-)/);
  return words.map((w, i) => (i > 0 && /^(of|the|and)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join("");
}

/**
 * Every label for one map, placed for both sizes. `avoid` are boxes (in frame units) the labels must
 * not cover, such as rank tags a map draws itself. `towns: false` leaves town names out.
 */
export function placeLabels(geo: GeoFile, f: Frame, { tags = [], pin = null, avoid = [], towns = true }: { tags?: TagIn[]; pin?: PinIn | null; avoid?: Box[]; towns?: boolean } = {}): MapLabel[] {
  const byZip = new Map(geo.zips.map((z) => [z.zip, z]));
  const townList = towns ? townsOf(geo, f) : [];
  const items: Array<{ key: string; kind: LabelKind; text: string; short: string | null; fx: number; fy: number; tone?: string }> = [];
  for (const t of tags) {
    const z = byZip.get(t.zip);
    if (!z?.center || z.center.length !== 2) continue;
    items.push({ key: `tag-${t.zip}`, kind: "tag", text: t.text, short: t.short ?? null, fx: f.x(z.center[1]), fy: f.y(z.center[0]), tone: t.tone });
  }
  // The business's name after the tags (they sit on fixed ZIP Codes), before the town names.
  if (pin) items.push({ key: "pin", kind: "pin", text: pin.name, short: null, fx: f.x(pin.lng), fy: f.y(pin.lat) - 36, tone: undefined });
  const tagged = new Set(tags.map((t) => t.zip));
  for (const town of townList) {
    if (town.zips.every((z) => tagged.has(z))) continue;
    items.push({ key: `town-${town.name}`, kind: "town", text: town.name, short: null, fx: town.x, fy: town.y });
  }

  type State = { wide: boolean; narrow: boolean; shortNarrow: boolean; shortWide: boolean; wx: number; wy: number; nx: number; ny: number };
  const shown = new Map<string, State>();
  for (const mode of MODES) {
    const s = mode.width / f.width;
    const placed: Box[] = avoid.map((b) => ({ x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s }));
    if (pin) placed.push({ x: f.x(pin.lng) * s - 10, y: f.y(pin.lat) * s - 22, w: 20, h: 22 });
    for (const it of items) {
      const state = shown.get(it.key) ?? { wide: false, narrow: false, shortNarrow: false, shortWide: false, wx: it.fx, wy: it.fy, nx: it.fx, ny: it.fy };
      const boxOf = (text: string, dx: number, dy: number): Box => {
        const w = text.length * mode.char + 14;
        return { x: it.fx * s - w / 2 + dx, y: it.fy * s - mode.h / 2 + dy, w, h: mode.h };
      };
      const inside = (b: Box) => b.x >= 0 && b.x + b.w <= mode.width && b.y >= 0 && b.y + b.h <= f.height * s;
      const clear = (b: Box) => inside(b) && !placed.some((p) => overlaps(p, b));
      const h = mode.h + 2;
      // Where a label may sit: on its point first, then a row or two above or below, then beside it.
      const spots = (text: string) => {
        const w = text.length * mode.char + 14;
        return it.kind === "pin"
          ? [[0, 0], [0, -h], [0, 52], [0, 52 + h], [w / 2 + 14, 26], [-w / 2 - 14, 26], [0, -2 * h], [0, 52 + 2 * h], [w / 2 + 14, 26 - h], [-w / 2 - 14, 26 - h]]
          : it.kind === "tag"
            ? [[0, 0], [0, -h], [0, h], [w * 0.6, 0], [-w * 0.6, 0], [0, -2 * h], [0, 2 * h], [w * 0.6, -h], [-w * 0.6, h]]
            : [[0, 0], [0, -h * 0.75], [0, h * 0.75]];
      };
      const tryText = (text: string) => {
        for (const [dx, dy] of spots(text)) {
          const b = boxOf(text, dx, dy);
          if (clear(b)) return { b, dx, dy };
        }
        return null;
      };
      let got = tryText(it.text);
      let short = false;
      if (!got && it.short) {
        got = tryText(it.short);
        short = !!got;
      }
      if (!got && it.kind === "tag") {
        // A tag always shows, short if it has short words, in the nearby spot it covers least.
        const text = it.short ?? it.text;
        const cover = (b: Box) => placed.reduce((sum, p) => sum + Math.max(0, Math.min(b.x + b.w, p.x + p.w) - Math.max(b.x, p.x)) * Math.max(0, Math.min(b.y + b.h, p.y + p.h) - Math.max(b.y, p.y)), 0) + (inside(b) ? 0 : 1e6);
        const best = spots(text)
          .map(([dx, dy]) => ({ b: boxOf(text, dx, dy), dx, dy }))
          .sort((a, b) => cover(a.b) - cover(b.b))[0];
        got = best;
        short = !!it.short;
      }
      if (got) {
        placed.push(got.b);
        const px = it.fx + got.dx / s;
        const py = it.fy + got.dy / s;
        if (mode.key === "wide") Object.assign(state, { wide: true, shortWide: short, wx: px, wy: py });
        else Object.assign(state, { narrow: true, shortNarrow: short, nx: px, ny: py });
      }
      shown.set(it.key, state);
    }
  }
  return items
    .map((it) => {
      const st = shown.get(it.key)!;
      return {
        key: it.key, kind: it.kind, text: it.text, short: it.short,
        x: (100 * st.wx) / f.width, y: (100 * st.wy) / f.height, nx: (100 * st.nx) / f.width, ny: (100 * st.ny) / f.height,
        wide: st.wide, narrow: st.narrow, shortNarrow: st.shortNarrow, shortWide: st.shortWide, tone: it.tone,
      };
    })
    .filter((l) => l.wide || l.narrow);
}

/** "Frederick County, Maryland": the title every tool map carries. */
export const placeTitle = (countyName: string) => `${countyName}, Maryland`;

/* ---------- the Maryland locator beside each map ---------- */


export type StateOutline = { counties: Array<{ fips: string; name: string; rings: number[][] }> };
export const STATE_PATH = "/tools/geo/state.json";

/** Maryland's counties, small, with `fips` marked: the locator that says where the map is. */
export function locator(state: StateOutline, fips: string, width = 112): { width: number; height: number; counties: Array<{ d: string; on: boolean }> } {
  const f = frameFor(state.counties.flatMap((c) => c.rings), width, 2);
  return { width: f.width, height: f.height, counties: state.counties.map((c) => ({ d: pathOf(c.rings, f), on: c.fips === fips })) };
}
