// Real, personal and utility property tax rates for every county and town, from SDAT's yearly table (PDF).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COUNTIES, get } from "../lib.mjs";

const PAGE = "https://dat.maryland.gov/Pages/Tax-Rates.aspx";
// SDAT's table names this county's own row without "County".
const COUNTY_ROW_NAMES = { Worcester: "Worcester County" };

/** July starts a new tax year. */
const taxYear = () => {
  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
};

export const meta = {
  name: "SDAT tax rates and homestead credit caps",
  urls: [PAGE],
  unit: "dollars per $100 of assessed value",
  note: "SDAT renames the PDF with each revision; re-run this source when the linked file changes.",
};

const ROW = /^(\S.*?)\s{2,}(\d+%|N\/A)((?:\s+[\d.]+){9})\s*$/;
const rate = (s) => Number(s);

export async function pull() {
  const year = taxYear();
  const page = await get(PAGE, { as: "text" });
  const href = [...page.matchAll(/href="([^"]*Tax%20Rates%20(\d{4})-\d{4}[^"]*\.pdf)"/gi)].find((m) => Number(m[2]) === year)?.[1];
  if (!href) throw new Error(`No ${year}-${year + 1} rate PDF linked from ${PAGE}`);
  const pdf = new URL(href, PAGE).href;

  const dir = mkdtempSync(join(tmpdir(), "sdat-"));
  writeFileSync(join(dir, "rates.pdf"), await get(pdf, { as: "buffer" }));
  const text = execFileSync("pdftotext", ["-layout", join(dir, "rates.pdf"), "-"]).toString();

  const countyNames = new Set(COUNTIES.map((c) => c.name));
  const rows = [];
  let county = null;
  for (const line of text.split("\n")) {
    const m = line.match(ROW);
    if (!m) continue;
    const name = m[1].trim();
    const asCounty = COUNTY_ROW_NAMES[name] ?? name;
    if (countyNames.has(asCounty)) county = asCounty;
    const [rm, rc, rs, pm, pc, ps, um, uc, us] = m[3].trim().split(/\s+/).map(rate);
    rows.push({
      jurisdiction: asCounty,
      county,
      homesteadCap: m[2],
      real: { municipal: rm, county: rc, state: rs },
      personal: { municipal: pm, county: pc, state: ps },
      utility: { municipal: um, county: uc, state: us },
    });
  }

  const found = new Set(rows.filter((r) => r.jurisdiction === r.county).map((r) => r.county));
  const missing = [...countyNames].filter((n) => !found.has(n));
  if (missing.length) throw new Error(`Rate table is missing a county row for: ${missing.join(", ")}`);
  return { year: `${year}-${year + 1}`, pdf, rows };
}
