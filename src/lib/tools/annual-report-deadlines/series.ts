/**
 * Numbered copy lists for the annual-report-deadlines tool: keys such as standingStep1, standingStep2, ...
 * Editors add, remove or reword steps in Sanity; the code never fixes how many there are.
 * Server only (reads the toolPage document through copy()).
 */
import { copy, type ToolPage } from "../content";

/** Keys `<prefix><n>` present in the document, in numeric order. */
export function seriesKeys(doc: ToolPage, prefix: string): string[] {
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  return doc.copy
    .map((c) => ({ key: c.key, n: pattern.exec(c.key)?.[1] }))
    .filter((c): c is { key: string; n: string } => c.n !== undefined)
    .sort((a, b) => Number(a.n) - Number(b.n))
    .map((c) => c.key);
}

/**
 * The values of a numbered list, in order. Fails the build when the list is empty, or when an
 * item is blank or uses a {token} (list items are shown as written).
 */
export function series(doc: ToolPage, prefix: string): string[] {
  const keys = seriesKeys(doc, prefix);
  if (!keys.length) throw new Error(`toolPage "${doc.slug.current}" (${doc._id}): copy needs at least one "${prefix}1" item.`);
  const t = copy(doc, keys, { tokens: Object.fromEntries(keys.map((k) => [k, []])) });
  return keys.map((k) => t[k]);
}

/** A link target from copy: must be an https URL, so an editor's typo fails the build. */
export function httpsLink(doc: ToolPage, key: string): string {
  const href = copy(doc, [key], { tokens: { [key]: [] } })[key].trim();
  let ok = false;
  try {
    ok = new URL(href).protocol === "https:";
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(`toolPage "${doc.slug.current}" (${doc._id}): copy "${key}" must be an https URL, not "${href}".`);
  return href;
}
