import type { LatLng } from './types';

/** Where the user is, in words: street and block, the wider area, and the city. */
export interface SpotLabel {
  /** "Bahria Town Phase-8", "F-7", "Clifton". */
  area: string;
  /** The exact street and block the user is on: "Street 42, Sector F Safari Homes". */
  spot?: string;
  /** "Rawalpindi", "Lahore" (may be a tehsil name such as "Rawalpindi Cantonment Tehsil"). */
  cityName?: string;
}

/** Names in Urdu script can't be matched to our area list; the other source or the area list is used instead. */
const latin = (s: unknown): string | undefined => (typeof s === 'string' && s.trim() && !/[؀-ۿ]/.test(s) ? s.replace(/\s+/g, ' ').trim() : undefined);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Street-level reverse geocoding from OpenStreetMap's Nominatim (https://nominatim.org). It names the road
 * and the block or sector ("Street 42, Sector F Safari Homes"), not just the town.
 */
export function nominatimReverseUrl(base: string, p: LatLng): string {
  return `${base}/reverse?format=jsonv2&lat=${p.lat.toFixed(6)}&lon=${p.lng.toFixed(6)}&zoom=18&addressdetails=1&accept-language=en`;
}

export function parseNominatim(json: unknown): SpotLabel | null {
  const j = json as { name?: unknown; address?: Record<string, unknown> } | null;
  const a = j?.address;
  if (!a || typeof a !== 'object') return null;
  const road = latin(a.road) ?? latin(a.pedestrian) ?? latin(a.footway) ?? latin(a.path);
  const block = latin(a.residential) ?? latin(a.neighbourhood) ?? latin(a.quarter) ?? latin(a.hamlet) ?? latin(a.allotments);
  const area = latin(a.suburb) ?? latin(a.city_district) ?? latin(a.town) ?? latin(a.village) ?? block;
  const cityName = latin(a.city) ?? latin(a.town) ?? latin(a.municipality) ?? latin(a.county);
  if (!area) return null;
  const parts: string[] = [];
  for (const part of [road ?? latin(j?.name), block]) {
    if (part && part.toLowerCase() !== area.toLowerCase() && !parts.some((x) => x.toLowerCase() === part.toLowerCase())) parts.push(capital(part));
  }
  return { area, spot: parts.length ? parts.join(', ').slice(0, 60) : undefined, cityName };
}
