/**
 * Logic for the BEPS Covered Building Check (the beps-buildings tool): matching an address against MDE's estimated list of
 * covered buildings, what that listing means under the rules, the building's emissions limits, the
 * alternative compliance fee, and each funding program's status on a given date.
 *
 * Facts and their sources (checked December 1, 2026; /home research report "Maryland BEPS for businesses"):
 * - Limits: COMAR 26.28.03.02 Table 1, kg CO2e per square foot of net direct (on-site fuel) emissions,
 *   interim 2030-2034 and 2035-2039, zero from 2040. https://regs.maryland.gov/us/md/exec/comar/26.28.03.02
 * - Excluded by statute: K-12 schools, manufacturing, agricultural, individually historic-designated
 *   buildings and, since HB 49 (Chapter 844 of 2025, in effect October 1, 2025), hospitals; COMAR also
 *   excludes federal buildings. Colleges are covered.
 * - Montgomery County runs its own program (25,000 sq ft and up, energy use targets); the State program
 *   is waived there under HB 49.
 * - Fee: $230 per metric ton over the limit in 2030, rising $4 a year (2020 dollars, inflation-adjusted).
 * Pure functions, no data imports, so the browser script can use them.
 */

/** Gross floor area at and above which a building is covered (parking excluded). */
export const THRESHOLD_SQFT = 35_000;
/** Listed floor areas above this are flagged as implausible rather than trusted (the list has 61 million). */
export const IMPLAUSIBLE_SQFT = 2_500_000;
export const MONTGOMERY_FIPS = "031";

/** COMAR 26.28.03.02 Table 1: [2030-2034, 2035-2039] kg CO2e per sq ft; null = the type has no standard ("exempt"). */
export const LIMITS: Readonly<Record<string, readonly [number, number] | null>> = {
  "Adult Education": [2.34, 1.17],
  "Ambulatory Surgical Center": [1.76, 0.88],
  Aquarium: [1.99, 1.0],
  "Bank Branch": [1.01, 0.5],
  "Bar/Nightclub": [1.7, 0.85],
  Barracks: [0.57, 0.29],
  "Bowling Alley": [2.07, 1.03],
  Casino: [1.03, 0.52],
  "College/University": [2.43, 1.21],
  "Convenience Store with Gas Station": [2.25, 1.13],
  "Convenience Store without Gas Station": [2.25, 1.13],
  "Convention Center": [0.39, 0.19],
  Courthouse: [1.14, 0.57],
  "Data Center": [1.26, 0.63],
  "Distribution Center": [0.58, 0.29],
  "Fast Food Restaurant": null,
  "Financial Office": [0.32, 0.16],
  "Fire Station": [1.7, 0.85],
  "Fitness Center/Health Club/Gym": [2.87, 1.43],
  "Food Sales": [2.25, 1.13],
  "Food Service": null,
  "Heated Swimming Pool": [2.07, 1.03],
  "Hospital (General Medical and Surgical)": [6.1, 3.05],
  Hotel: [1.47, 0.74],
  "Ice/Curling Rink": [2.07, 1.03],
  "Indoor Arena": [1.03, 0.52],
  "K-12 School": null,
  Laboratory: [5.35, 2.68],
  Library: [1.92, 0.96],
  "Lifestyle Center": [0.91, 0.46],
  "Mailing Center/Post Office": [0.92, 0.46],
  "Medical Office": [0.18, 0.09],
  "Movie Theater": [0.78, 0.39],
  "Multifamily Housing": [0.82, 0.41],
  Museum: [0.75, 0.38],
  "Non-Refrigerated Warehouse": [0.09, 0.05],
  Office: [0.22, 0.11],
  "Other — Education": [1.59, 0.8],
  "Other — Entertainment/Public Assembly": [0.54, 0.27],
  "Other — Lodging/Residential": [0.002, 0.001],
  "Other — Mall": [1.4, 0.7],
  "Other — Other": [1.6, 0.8],
  "Other — Public Services": [2.12, 1.06],
  "Other — Recreation": [0.7, 0.35],
  "Other — Restaurant/Bar": null,
  "Other — Services": [2.63, 1.31],
  "Other — Specialty Hospital": [6.1, 3.05],
  "Other — Stadium": [0.31, 0.16],
  "Other — Technology/Science": [0.001, 0.001],
  "Outpatient Rehabilitation/Physical Therapy": [1.76, 0.88],
  Parking: null,
  "Performing Arts": [2.38, 1.19],
  "Personal Services (Health/Beauty, Dry Cleaning, etc.)": [2.17, 1.09],
  "Police Station": [1.52, 0.76],
  "Pre-school/Daycare": [2.45, 1.23],
  "Prison/Incarceration": [0.57, 0.29],
  "Race Track": [1.03, 0.52],
  "Refrigerated Warehouse": [1.37, 0.69],
  "Repair Services (Vehicle, Shoe, Locksmith, etc.)": [2.16, 1.08],
  "Residence Hall/Dormitory": [0.7, 0.35],
  "Residential Care Facility": [1.43, 0.72],
  Restaurant: null,
  "Retail Store": [0.6, 0.3],
  "Roller Rink": [2.07, 1.03],
  "Self-Storage Facility": [0.19, 0.1],
  "Senior Living Community": [1.43, 0.72],
  "Social/Meeting Hall": [1.53, 0.76],
  "Stadium (Closed)": [0.31, 0.16],
  "Stadium (Open)": [0.32, 0.16],
  "Strip Mall": [1.9, 0.95],
  "Supermarket/Grocery Store": [2.25, 1.13],
  "Transportation Terminal/Station": [2.22, 1.11],
  "Urgent Care/Clinic/Other Outpatient": [1.76, 0.88],
  "Vehicle Dealership": [2.23, 1.12],
  "Veterinary Office": [1.76, 0.88],
  "Vocational School": [2.34, 1.17],
  "Wholesale Club/Supercenter": [0.6, 0.3],
  "Worship Facility": [0.87, 0.44],
  Zoo: [1.03, 0.52],
};
export const LIMITS_SOURCE = "https://regs.maryland.gov/us/md/exec/comar/26.28.03.02";

/** The dataset's spellings that differ from Table 1's, mapped to Table 1's name. */
const ALIASES: Readonly<Record<string, string>> = {
  "Automobile Dealership": "Vehicle Dealership",
  "Community Center and Social Meeting Hall": "Social/Meeting Hall",
  "Enclosed Mall": "Other — Mall",
  "Hospital (General Medical & Surgical)": "Hospital (General Medical and Surgical)",
  Other: "Other — Other",
  "Pre-School/Daycare": "Pre-school/Daycare",
  "Repair Services (Vehicle, Shoe, Locksmith, etc)": "Repair Services (Vehicle, Shoe, Locksmith, etc.)",
  "Stadium(Open)": "Stadium (Open)",
  "Vehicle Repair Services": "Repair Services (Vehicle, Shoe, Locksmith, etc.)",
  "Other - Public Service": "Other — Public Services",
};

/** Table 1's name for a listed use, or null when the use is unknown or has no row. */
export function tableType(use: string | null | undefined): string | null {
  const raw = (use ?? "").trim();
  if (!raw || /^unknown$/i.test(raw)) return null;
  const named = ALIASES[raw] ?? raw.replace(/^Other - /, "Other — ");
  return Object.hasOwn(LIMITS, named) ? named : null;
}

/** Why a listed use is excluded by law, or null. Only what the listed use itself shows. */
export type Exclusion = "school" | "hospital" | "manufacturing" | "agricultural";
export function exclusionOf(use: string | null | undefined): Exclusion | null {
  const u = (use ?? "").toLowerCase();
  if (u === "k-12 school") return "school";
  if (u.startsWith("hospital (general") || u === "other - specialty hospital") return "hospital";
  if (u.startsWith("manufacturing")) return "manufacturing";
  if (u === "agriculture") return "agricultural";
  return null;
}

/** One building from the list: [UBID, address, city, ZIP, county FIPS, use, floor area, lat, lng]. */
export type SiteRow = [string | null, string | null, string | null, string | null, string | null, string | null, number | null, number | null, number | null];
export type Site = { ubid: string | null; address: string | null; city: string | null; zip: string | null; fips: string | null; use: string | null; sqft: number | null; lat: number | null; lng: number | null };
export const siteOf = (r: SiteRow): Site => ({ ubid: r[0], address: r[1], city: r[2], zip: r[3], fips: r[4], use: r[5], sqft: r[6], lat: r[7], lng: r[8] });

const STREET_WORDS: Readonly<Record<string, string>> = {
  street: "st", st: "st", avenue: "ave", ave: "ave", av: "ave", road: "rd", rd: "rd", drive: "dr", dr: "dr", court: "ct", ct: "ct",
  boulevard: "blvd", blvd: "blvd", lane: "ln", ln: "ln", place: "pl", pl: "pl", parkway: "pkwy", pkwy: "pkwy", circle: "cir", cir: "cir",
  highway: "hwy", hwy: "hwy", terrace: "ter", ter: "ter", way: "way", pike: "pike", square: "sq", sq: "sq", trail: "trl", trl: "trl",
  north: "n", n: "n", south: "s", s: "s", east: "e", e: "e", west: "w", w: "w",
};
/** Words of an address, lower case, punctuation gone, street types and directions abbreviated. */
export function addressWords(text: string | null | undefined): string[] {
  return (text ?? "")
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => STREET_WORDS[w] ?? w);
}

/**
 * Buildings whose address matches what was typed: every typed word must start a word of the address
 * (with the city and ZIP), and a typed house number must equal the listed one. Best first: exact
 * house number, then fewer extra words, then larger buildings. At most `limit`.
 */
export function searchSites(rows: readonly SiteRow[], query: string, limit = 8): Site[] {
  const q = addressWords(query);
  if (q.length === 0 || q.join("").length < 3) return [];
  const hits: Array<{ s: Site; score: number }> = [];
  for (const r of rows) {
    if (!r[1]) continue;
    const words = addressWords(`${r[1]} ${r[2] ?? ""} ${r[3] ?? ""}`);
    const street = addressWords(r[1]);
    let ok = true;
    for (const [i, w] of q.entries()) {
      if (i === 0 && /^\d+$/.test(w)) {
        if (street[0] !== w) { ok = false; break; }
        continue;
      }
      if (!words.some((x) => x.startsWith(w))) { ok = false; break; }
    }
    if (!ok) continue;
    hits.push({ s: siteOf(r), score: (words.length - q.length) * 10 - Math.min(9, Math.log10((r[6] ?? 0) + 1)) });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map((h) => h.s);
}

/** "7211 BANK CT" to "7211 Bank Ct"; mixed-case text is kept as listed. */
export function niceCase(text: string | null | undefined): string {
  const s = (text ?? "").trim();
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Ii|Iii|Iv)\b/g, (m) => m.toUpperCase());
}

/**
 * What the listing means. Montgomery wins over everything: the State program is waived there. A listing
 * with no use is "unknown" rather than "covered": coverage turns on the real use.
 */
export type Verdict = "covered" | "excluded" | "montgomery" | "small" | "unknown";
export type Flag = "unknownUse" | "noRow" | "noSize" | "implausibleSize";
export type Check = { verdict: Verdict; exclusion: Exclusion | null; type: string | null; limits: readonly [number, number] | null; flags: Flag[] };
export function checkSite(site: Site): Check {
  const exclusion = exclusionOf(site.use);
  const type = tableType(site.use);
  const flags: Flag[] = [];
  if (!site.use || /^unknown$/i.test(site.use)) flags.push("unknownUse");
  else if (!type && !exclusion) flags.push("noRow");
  if (site.sqft === null || !(site.sqft > 0)) flags.push("noSize");
  else if (site.sqft > IMPLAUSIBLE_SQFT) flags.push("implausibleSize");
  let verdict: Verdict = "covered";
  if (site.fips === MONTGOMERY_FIPS) verdict = "montgomery";
  else if (exclusion) verdict = "excluded";
  else if (site.sqft !== null && site.sqft > 0 && site.sqft < THRESHOLD_SQFT) verdict = "small";
  else if (flags.includes("unknownUse")) verdict = "unknown";
  return { verdict, exclusion, type, limits: type ? LIMITS[type] ?? null : null, flags };
}

/** Metric tons a year a limit allows a building: kg per sq ft times floor area, to tonnes. */
export const allowedTons = (kgPerSqft: number, sqft: number) => (kgPerSqft * sqft) / 1000;

/** The fee per excess metric ton in a year, 2020 dollars: $230 in 2030, up $4 a year. */
export const feeRate = (year: number) => 230 + 4 * (year - 2030);
export const FEE_YEARS = [2030, 2031, 2032, 2033, 2034, 2035, 2036, 2037, 2038, 2039, 2040] as const;

/** Each year's limit, excess and fee if emissions stay at `tons`; dollars rounded down. */
export type FeeYear = { year: number; limit: number; over: number; rate: number; fee: number };
export function feeSchedule(limits: readonly [number, number], sqft: number, tons: number): FeeYear[] {
  return FEE_YEARS.map((year) => {
    const kg = year >= 2040 ? 0 : year >= 2035 ? limits[1] : limits[0];
    const limit = allowedTons(kg, sqft);
    const over = Math.max(0, tons - limit);
    const rate = feeRate(year);
    return { year, limit, over, rate, fee: Math.floor(Math.round(over * rate * 100) / 100) };
  });
}

/** A program's status on a date: before its deadline it is open (or ending), after it closed. */
export type Program = { id: string; closes: string | null; launched: boolean };
export type ProgramState = "open" | "closing" | "closed" | "notLaunched" | "rolling";
/** Days before a deadline when "open" becomes "closing". */
export const CLOSING_DAYS = 30;
export function programState(p: Program, now: number): ProgramState {
  if (!p.launched) return "notLaunched";
  if (!p.closes) return "rolling";
  const end = Date.parse(p.closes);
  if (now > end) return "closed";
  return end - now <= CLOSING_DAYS * 86_400_000 ? "closing" : "open";
}

/** Funding rows with their deadlines (ISO, Eastern time written as UTC offsets). */
export const PROGRAMS: readonly Program[] = [
  { id: "grant", closes: "2026-12-09T15:00:00-05:00", launched: true },
  { id: "empower", closes: "2026-12-31T23:59:59-05:00", launched: true },
  { id: "pace", closes: null, launched: true },
  { id: "meeha", closes: null, launched: true },
  { id: "assist", closes: null, launched: false },
  { id: "federal", closes: "2026-06-30T23:59:59-04:00", launched: true },
];

/** MD-PACE counties (Maryland Clean Energy Center); Montgomery and Prince George's run their own. FIPS codes. */
export const MDPACE_FIPS = ["001", "003", "510", "005", "013", "015", "017", "021", "019", "023", "025", "027", "029", "035", "041", "043", "045"];
export const OWN_PACE_FIPS = ["031", "033"];
