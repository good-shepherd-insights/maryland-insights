/**
 * Where a Google listing sits, for filling in the ZIP Codes to search: its ZIP Code and county from
 * its address, or, for a listing that hides its address (a service-area business), the county of
 * the nearest Maryland ZIP Code center to the point Google gives. Server side (reads data.ts).
 */
import { zips } from "./data";
import { placeArea } from "./scan";

/** A point farther than this from every Maryland ZIP Code center is not placed in Maryland. */
const MAX_KM = 25;

/** Great-circle distance in kilometers. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The Maryland ZIP Code whose center is nearest a point, within MAX_KM, or null. */
export function nearestZip(point: { lat: number; lng: number }): { zip: string; county: string } | null {
  let best: { zip: string; county: string } | null = null;
  let bestKm = MAX_KM;
  for (const z of zips) {
    if (z.center?.length !== 2) continue;
    const km = distanceKm(point, { lat: z.center[0], lng: z.center[1] });
    if (km < bestKm) {
      bestKm = km;
      best = { zip: z.zip, county: z.county };
    }
  }
  return best;
}

export type HomeArea = { zip: string | null; county: string | null; location: { lat: number; lng: number } | null };

type PlaceLike = Parameters<typeof placeArea>[0] & { location?: { latitude?: number; longitude?: number } };

/** The listing's ZIP Code (from its address only), its county (address, else nearest ZIP center) and point. */
export function homeArea(place: PlaceLike): HomeArea {
  const lat = place.location?.latitude;
  const lng = place.location?.longitude;
  const location = typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  const fromAddress = placeArea(place);
  if (fromAddress.county) return { ...fromAddress, location };
  // No Maryland county in the address. A listing whose address names another state stays unplaced.
  const state = place.addressComponents?.find((c) => c.types?.includes("administrative_area_level_1"))?.shortText;
  if (state && state !== "MD") return { zip: null, county: null, location };
  const near = location ? nearestZip(location) : null;
  return { zip: fromAddress.zip, county: near?.county ?? null, location };
}
