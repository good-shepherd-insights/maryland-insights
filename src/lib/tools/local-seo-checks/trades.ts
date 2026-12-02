/**
 * Search phrases to suggest once a Google listing is picked, from its trade: Google's primary type
 * code ("roofing_contractor") first, then words of its display name ("HVAC contractor"), and last the
 * display name itself in lower case. Each list is what a customer types for that trade, without a town
 * (the audit searches from each ZIP Code). Pure: shared by the page script and the tests.
 */

type Trade = { phrases: readonly string[] };

const TRADES: Record<string, Trade> = {
  landscaping: { phrases: ["landscaping", "lawn care", "landscaper near me", "hardscaping", "tree service"] },
  plumbing: { phrases: ["plumber", "emergency plumber", "drain cleaning", "water heater repair", "plumber near me"] },
  electrical: { phrases: ["electrician", "electrical contractor", "panel upgrade", "electrician near me"] },
  hvac: { phrases: ["hvac repair", "ac repair", "furnace repair", "heat pump installation", "hvac contractor"] },
  roofing: { phrases: ["roofing", "roof repair", "roof replacement", "roofer near me", "gutter installation"] },
  contractor: { phrases: ["general contractor", "home remodeling", "kitchen remodel", "basement finishing", "contractor near me"] },
  painting: { phrases: ["painter", "house painting", "interior painting", "exterior painting"] },
  cleaning: { phrases: ["house cleaning", "cleaning service", "deep cleaning", "move out cleaning", "commercial cleaning"] },
  pest: { phrases: ["pest control", "exterminator", "termite treatment", "mosquito control"] },
  locksmith: { phrases: ["locksmith", "emergency locksmith", "lock change", "car lockout"] },
  moving: { phrases: ["movers", "moving company", "local movers", "piano movers"] },
  dentist: { phrases: ["dentist", "dentist near me", "teeth cleaning", "emergency dentist", "pediatric dentist"] },
  lawyer: { phrases: ["lawyer", "personal injury lawyer", "family lawyer", "attorney near me", "estate planning attorney"] },
  restaurant: { phrases: ["restaurant", "restaurants near me", "takeout", "dinner near me", "lunch near me"] },
  salon: { phrases: ["hair salon", "haircut", "hair color", "salon near me", "balayage"] },
  barber: { phrases: ["barber", "barbershop", "men's haircut", "barber near me"] },
  auto: { phrases: ["auto repair", "mechanic", "brake repair", "oil change", "car repair near me"] },
  realEstate: { phrases: ["real estate agent", "realtor", "homes for sale", "sell my house"] },
  accounting: { phrases: ["accountant", "tax preparation", "bookkeeping", "cpa near me"] },
  insurance: { phrases: ["insurance agent", "home insurance", "auto insurance", "insurance agency near me"] },
  vet: { phrases: ["veterinarian", "vet near me", "animal hospital", "emergency vet"] },
  chiropractor: { phrases: ["chiropractor", "chiropractor near me", "back pain treatment"] },
  bakery: { phrases: ["bakery", "custom cakes", "bakery near me", "cupcakes"] },
  florist: { phrases: ["florist", "flower delivery", "wedding flowers"] },
  gym: { phrases: ["gym", "gym near me", "personal trainer", "fitness classes"] },
};

/** Google primary type codes (Places API, Table A) to a trade. */
const BY_TYPE: Record<string, keyof typeof TRADES> = {
  landscaper: "landscaping", plumber: "plumbing", electrician: "electrical", roofing_contractor: "roofing", general_contractor: "contractor",
  painter: "painting", locksmith: "locksmith", moving_company: "moving", dentist: "dentist", dental_clinic: "dentist", lawyer: "lawyer",
  restaurant: "restaurant", hair_salon: "salon", beauty_salon: "salon", hair_care: "salon", barber_shop: "barber", car_repair: "auto",
  real_estate_agency: "realEstate", accounting: "accounting", insurance_agency: "insurance", veterinary_care: "vet", chiropractor: "chiropractor",
  bakery: "bakery", florist: "florist", gym: "gym", fitness_center: "gym",
};

/** Words of a display name ("HVAC contractor", "Lawn care service") to a trade, most specific first. */
const BY_WORDS: Array<[RegExp, keyof typeof TRADES]> = [
  [/\b(hvac|heating|air condition|furnace)/, "hvac"], [/\b(landscap|lawn|hardscap|tree service)/, "landscaping"], [/\broof/, "roofing"],
  [/\bplumb/, "plumbing"], [/\belectric/, "electrical"], [/\bpaint/, "painting"], [/\b(clean|maid|janitor)/, "cleaning"],
  [/\b(pest|extermin|termite)/, "pest"], [/\blocksmith/, "locksmith"], [/\bmov(er|ing)/, "moving"], [/\b(dentist|dental|orthodont)/, "dentist"],
  [/\b(lawyer|attorney|law firm|legal)/, "lawyer"], [/\b(restaurant|grill|diner|pizza|bistro|eatery)/, "restaurant"], [/\bbarber/, "barber"],
  [/\b(salon|hair)/, "salon"], [/\b(auto|car repair|mechanic|tire|brake)/, "auto"], [/\b(real estate|realtor|realty)/, "realEstate"],
  [/\b(account|tax|bookkeep|cpa)/, "accounting"], [/\binsurance/, "insurance"], [/\b(veterin|animal hospital)/, "vet"],
  [/\bchiropract/, "chiropractor"], [/\b(bakery|cake)/, "bakery"], [/\bflor(ist|al)/, "florist"], [/\b(gym|fitness)/, "gym"],
  [/\b(general contractor|remodel|construction|builder|home improvement)/, "contractor"],
];

/** Most suggestions shown. */
export const MAX_SUGGESTIONS = 5;

/**
 * Suggested search phrases for a listing: from its type code, else its display name's words, else the
 * display name in lower case; empty when Google gives neither.
 */
export function phrasesFor(primaryType: string | null | undefined, label: string | null | undefined): string[] {
  const name = (label ?? "").trim().toLowerCase();
  const trade = (primaryType && BY_TYPE[primaryType]) || BY_WORDS.find(([re]) => re.test(name))?.[1];
  if (trade) return TRADES[trade].phrases.slice(0, MAX_SUGGESTIONS);
  return name && name.length <= 60 ? [name] : [];
}

/** The trade a listing belongs to ("roofing", "salon"...), from its type code, else its display name's words; null when neither fits. */
export function tradeOf(primaryType: string | null | undefined, label: string | null | undefined): string | null {
  const name = (label ?? "").trim().toLowerCase();
  return (primaryType && BY_TYPE[primaryType]) || BY_WORDS.find(([re]) => re.test(name))?.[1] || null;
}

/** The trade as the helper line names it ("Roofing Contractor" gives "roofing contractors"), or null. */
export function tradePlural(label: string | null | undefined): string | null {
  const name = (label ?? "").trim().toLowerCase();
  if (!name || name.length > 60) return null;
  return /s$/.test(name) ? name : `${name}s`;
}

/** Each trade's County Business Patterns industry (NAICS 2017), for the rival-firm count. */
const NAICS: Record<keyof typeof TRADES, string> = {
  hvac: "238220", plumbing: "238220", roofing: "238160", electrical: "238210", contractor: "236118", painting: "238320",
  landscaping: "561730", cleaning: "561720", pest: "561710", locksmith: "561622", moving: "484210", dentist: "621210",
  chiropractor: "621310", lawyer: "541110", accounting: "5412", insurance: "524210", realEstate: "531210", vet: "541940",
  restaurant: "722511", salon: "812112", barber: "812111", auto: "811111", bakery: "311811", florist: "453110", gym: "713940",
};

/** The NAICS code of a listing's trade (type code first, then its display name's words); null when no trade fits. */
export function naicsFor(primaryType: string | null | undefined, label: string | null | undefined): string | null {
  const trade = tradeOf(primaryType, label);
  return trade ? (NAICS[trade as keyof typeof TRADES] ?? null) : null;
}
