// Product page sections are stored in Sanity in one shared shape, so the two product pages fit the
// dataset's limit on unique field paths. Every section and item uses the same few field names
// (title, body, label, …), and every nested list or object becomes an entry of one `items` list,
// tagged with its original name. FIELDS (fields.mjs) maps the shared names back to each section
// type's own field names, so components receive exactly the props they were built for.
import { FIELDS } from "./fields.mjs";

const POOLS = {
  string: ["title", "body", "label", "value", "note", "link", "text", "detail", "caption", "alt", "src", "icon", "tone", "kicker", "eyebrow", "source", "name", "summary", "prefix", "suffix", "before", "after", "extra", "more"],
  number: ["width", "height", "count", "amount", "size"],
  boolean: ["flag", "flag2", "flag3"],
};
const scalarKind = (v) => (v === null || typeof v === "string" ? "string" : typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : null);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const plainList = (v) => v.every((x) => !isObj(x) && !Array.isArray(x));

/** Field maps for a set of sections: { [_type]: { [path]: { field: sharedName } } }. Extends `base`, so names already
 * in use never move: run it with the current FIELDS when a section gains a field. */
export function buildFields(sections, base = {}) {
  const maps = structuredClone(base);
  const walk = (type, at, obj) => {
    const map = (maps[type][at] ??= {});
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith("_")) continue;
      const kind = scalarKind(v);
      if (kind) {
        if (map[k]) continue;
        const used = new Set(Object.values(map));
        const slot = POOLS[kind].find((s) => !used.has(s));
        if (!slot) throw new Error(`${type} ${at || "(root)"}: more ${kind} fields than shared names`);
        map[k] = slot;
      } else if (Array.isArray(v)) v.forEach((x) => isObj(x) && walk(type, `${at}.${k}`, x));
      else if (isObj(v)) walk(type, `${at}.${k}`, v);
    }
  };
  for (const s of sections) {
    maps[s._type] ??= {};
    walk(s._type, "", s);
  }
  return maps;
}

function enc(obj, type, at, fields) {
  const map = fields[type]?.[at] ?? {};
  const out = {};
  const items = [];
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("_")) out[k] = v;
    else if (scalarKind(v)) {
      if (!map[k]) throw new Error(`${type} ${at || "(root)"}.${k} has no shared name: regenerate src/lib/products/fields.mjs`);
      out[map[k]] = v;
    } else if (Array.isArray(v)) {
      items.push(plainList(v) && v.length ? { _key: k, kind: k, values: v } : { _key: k, kind: k, items: v.map((x) => enc(x, type, `${at}.${k}`, fields)) });
    } else items.push({ _key: k, kind: `@${k}`, items: [enc(v, type, `${at}.${k}`, fields)] });
  }
  if (items.length) out.items = items;
  return out;
}

function dec(obj, type, at, fields) {
  if (!isObj(obj)) return obj;
  const back = Object.fromEntries(Object.entries(fields[type]?.[at] ?? {}).map(([k, s]) => [s, k]));
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("_")) out[k] = v;
    else if (k === "items" && Array.isArray(v)) {
      for (const g of v) {
        const name = String(g?.kind ?? "").replace(/^@/, "");
        if (!name) continue;
        if (g.kind.startsWith("@")) out[name] = dec(g.items?.[0] ?? {}, type, `${at}.${name}`, fields);
        else if (Array.isArray(g.values)) out[name] = g.values;
        else out[name] = (g.items ?? []).map((x) => dec(x, type, `${at}.${name}`, fields));
      }
    } else if (back[k]) out[back[k]] = v;
  }
  return out;
}

/** A section in Sanity's shared shape. Throws on a field the maps do not know. */
export const encodeSection = (section, fields = FIELDS) => enc(section, section._type, "", fields);
/** A section as its component expects it. */
export const decodeSection = (section, fields = FIELDS) => (isObj(section) ? dec(section, section._type, "", fields) : section);
/** A productPage document with its sections decoded; other documents pass through. */
export const decodeProductPage = (doc) =>
  doc?._type === "productPage" && Array.isArray(doc.sections) ? { ...doc, sections: doc.sections.map((s) => decodeSection(s)) } : doc;
