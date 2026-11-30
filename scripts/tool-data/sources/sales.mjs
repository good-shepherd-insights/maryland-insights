// Median recorded home sale price by ZIP, computed by the state's parcel service in one statewide query.
import { COUNTIES, get, withQuery } from "../lib.mjs";

const PARCELS = "https://mdgeodata.md.gov/imap/rest/services/PlanningCadastre/MD_PropertyData/MapServer/0/query";
const YEARS = 3;

const ymd = (d) => d.toISOString().slice(0, 10).replaceAll("-", "");
const since = () => `${new Date().getFullYear() - YEARS}0101`;

export const meta = {
  name: "Maryland Property Data, Parcel Points (MD iMAP, MDP, SDAT)",
  urls: [PARCELS],
  get period() {
    return `Transfers from ${since().slice(0, 4)}-01-01`;
  },
  note:
    "Median consideration (CONSIDR1) of residential and residential-condominium transfers over $1,000, by the parcel's ZIP (ZIPCODE), " +
    "computed by the service (percentile_cont 0.5) over the whole ZIP, across counties; byCounty splits a ZIP that spans counties, " +
    "and jurs names the county with the most of its sales. The layer holds one point per tax account (checked: no account appears twice), " +
    "so each parcel counts only its latest recorded transfer: a parcel sold twice in the period counts once, at its later price, " +
    "and a sale followed by a later transfer of $1,000 or less (to a trust, say) is not counted. Land use is the parcel's current use. " +
    "Transfer dates after the day the data was pulled are left out. ZIP codes with no ZIP Code Tabulation Area (such as 21522) " +
    "are in this file but not in the ZIP areas the tools list.",
};

const where = (today) => `DESCLU IN ('Residential','Residential Condominium') AND CONSIDR1>1000 AND TRADATE>='${since()}' AND TRADATE<='${today}'`;
const STATS = JSON.stringify([
  { statisticType: "percentile_cont", onStatisticField: "CONSIDR1", outStatisticFieldName: "median", statisticParameters: { value: 0.5 } },
  { statisticType: "count", onStatisticField: "ACCTID", outStatisticFieldName: "sales" },
]);

async function stats(groupBy, today) {
  const res = await get(withQuery(PARCELS, { f: "json", where: where(today), outStatistics: STATS, groupByFieldsForStatistics: groupBy }));
  if (res.error) throw new Error(`Parcels (${groupBy}): ${res.error.message}`);
  if (res.exceededTransferLimit) throw new Error(`Parcels (${groupBy}): more groups than the service returns in one answer.`);
  return res.features.map((f) => f.attributes);
}

/** Whole-ZIP medians, with a per-county split for ZIPs whose sales fall in more than one county. */
export function combine(byZip, byZipCounty, known = new Set(COUNTIES.map((c) => c.jurs))) {
  const split = {};
  for (const a of byZipCounty) {
    if (!a.ZIPCODE || !a.sales || !known.has(a.JURSCODE)) continue;
    (split[a.ZIPCODE] ??= {})[a.JURSCODE] = { median: Math.round(a.median), sales: a.sales };
  }
  const zips = {};
  for (const a of byZip) {
    if (!/^\d{5}$/.test(a.ZIPCODE ?? "") || !a.sales) continue;
    const parts = split[a.ZIPCODE] ?? {};
    const jurs = Object.keys(parts).sort((x, y) => parts[y].sales - parts[x].sales || x.localeCompare(y))[0];
    if (!jurs) continue; // no sale in a known county: not a Maryland ZIP's figure
    zips[a.ZIPCODE] = { median: Math.round(a.median), sales: a.sales, jurs, ...(Object.keys(parts).length > 1 ? { byCounty: parts } : {}) };
  }
  return zips;
}

export async function pull() {
  const today = ymd(new Date());
  const [byZip, byZipCounty] = await Promise.all([stats("ZIPCODE", today), stats("ZIPCODE,JURSCODE", today)]);
  return { zips: combine(byZip, byZipCounty) };
}
