// Median recorded home sale price by ZIP, computed by the state's parcel service (one call per county).
import { COUNTIES, get, withQuery } from "../lib.mjs";

const PARCELS = "https://mdgeodata.md.gov/imap/rest/services/PlanningCadastre/MD_PropertyData/MapServer/0/query";
const YEARS = 3;

const since = () => `${new Date().getFullYear() - YEARS}0101`;

export const meta = {
  name: "Maryland Property Data, Parcel Points (MD iMAP, MDP, SDAT)",
  urls: [PARCELS],
  get period() {
    return `Transfers from ${since().slice(0, 4)}-01-01`;
  },
  note: "Median consideration of residential and residential-condominium transfers over $1,000, by the parcel's ZIP. A ZIP spanning counties keeps the county with the most sales.",
};

export async function pull() {
  const zips = {};
  for (const { jurs } of COUNTIES) {
    const res = await get(
      withQuery(PARCELS, {
        f: "json",
        where: `JURSCODE='${jurs}' AND DESCLU IN ('Residential','Residential Condominium') AND CONSIDR1>1000 AND TRADATE>='${since()}'`,
        outStatistics: JSON.stringify([
          { statisticType: "percentile_cont", onStatisticField: "CONSIDR1", outStatisticFieldName: "median", statisticParameters: { value: 0.5 } },
          { statisticType: "count", onStatisticField: "ACCTID", outStatisticFieldName: "sales" },
        ]),
        groupByFieldsForStatistics: "ZIPCODE",
      }),
    );
    if (res.error) throw new Error(`Parcels ${jurs}: ${res.error.message}`);
    for (const { attributes: a } of res.features) {
      if (!a.ZIPCODE || !a.sales || (zips[a.ZIPCODE]?.sales ?? 0) >= a.sales) continue;
      zips[a.ZIPCODE] = { median: Math.round(a.median), sales: a.sales, jurs };
    }
  }
  return { zips };
}
