import { haversineM } from './geo';
import { estimatePrice } from './price';
import { cityFor, nearestArea } from './regions';
import type { Category, Place } from './types';

/** One place as the google-places server function returns it (see backend/supabase/functions). */
export interface GooglePlaceRow {
  id: string;
  name: string;
  lat: number;
  lng: number;
  types: string[];
  primaryType?: string;
  address?: string;
}

// Google place types → the app's tab and place type (which picks the icon and price rules).
const KINDS: [string, Category, string][] = [
  ['fast_food_restaurant', 'eat', 'fast_food'],
  ['meal_takeaway', 'eat', 'fast_food'],
  ['cafe', 'eat', 'cafe'],
  ['coffee_shop', 'eat', 'cafe'],
  ['bakery', 'eat', 'cafe'],
  ['ice_cream_shop', 'eat', 'ice_cream'],
  ['restaurant', 'eat', 'restaurant'],
  ['lodging', 'stay', 'hotel'],
  ['hotel', 'stay', 'hotel'],
  ['guest_house', 'stay', 'guest_house'],
  ['museum', 'visit', 'museum'],
  ['art_gallery', 'visit', 'gallery'],
  ['zoo', 'visit', 'zoo'],
  ['amusement_park', 'visit', 'theme_park'],
  ['park', 'visit', 'park'],
  ['shopping_mall', 'visit', 'mall'],
  ['market', 'visit', 'marketplace'],
  ['historical_landmark', 'visit', 'historic'],
  ['tourist_attraction', 'visit', 'attraction'],
  ['atm', 'need', 'atm'],
  ['bank', 'need', 'bank'],
  ['pharmacy', 'need', 'pharmacy'],
  ['drugstore', 'need', 'pharmacy'],
  ['hospital', 'need', 'hospital'],
  ['doctor', 'need', 'clinic'],
  ['mosque', 'need', 'place_of_worship'],
  ['church', 'need', 'place_of_worship'],
  ['gas_station', 'need', 'fuel'],
  ['police', 'need', 'police'],
  ['supermarket', 'need', 'supermarket'],
  ['bus_station', 'need', 'bus_station'],
];

function classifyGoogle(primaryType: string | undefined, types: string[]): { category: Category; kind: string } | null {
  for (const t of [primaryType, ...types]) {
    const hit = KINDS.find(([g]) => g === t);
    if (hit) return { category: hit[1], kind: hit[2] };
  }
  return null;
}

/** A Google result as an app place: marked as from Google, with our own price estimate and labels. */
export function googleToPlace(g: GooglePlaceRow): Place | null {
  if (!g?.id || !g.name || !Number.isFinite(g.lat) || !Number.isFinite(g.lng)) return null;
  const cls = classifyGoogle(g.primaryType, g.types ?? []);
  if (!cls) return null;
  const pos = { lat: g.lat, lng: g.lng };
  const area = nearestArea(pos)?.name;
  return {
    id: `google:${g.id}`,
    googleId: g.id,
    name: g.name.slice(0, 120),
    category: cls.category,
    kind: cls.kind,
    area,
    city: cityFor(pos, area).city,
    address: g.address,
    lat: g.lat,
    lng: g.lng,
    source: 'google',
    ...estimatePrice({ category: cls.category, kind: cls.kind, name: g.name, area }),
  };
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ ]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !['the', 'and', 'restaurant', 'hotel', 'cafe', 'pvt', 'ltd'].includes(w));

function sameWords(wa: string[], wb: string[], a: string, b: string): boolean {
  if (!wa.length || !wb.length) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const shared = wa.filter((w) => wb.includes(w)).length;
  return shared / Math.min(wa.length, wb.length) >= 0.6;
}

/** Same place under slightly different names ("Savour Foods" vs "Savour Foods Saddar"). */
export function sameName(a: string, b: string): boolean {
  return sameWords(words(a), words(b), a, b);
}

/** Our own places plus Google's, without listing a place twice. Our own copy wins (it has prices, reviews…). */
export function mergeGoogle(own: Place[], google: Place[], withinM = 120): Place[] {
  if (!google.length) return own;
  const dLat = withinM / 111320;
  // Each own place's name is split into words at most once, and only if it is close to a Google place.
  const ownWords = new Map<Place, string[]>();
  const extra = google.filter((g) => {
    const gw = words(g.name);
    const dLng = dLat / Math.max(Math.cos((g.lat * Math.PI) / 180), 0.01);
    for (const p of own) {
      if (Math.abs(p.lat - g.lat) > dLat || Math.abs(p.lng - g.lng) > dLng || haversineM(p, g) > withinM) continue;
      let pw = ownWords.get(p);
      if (!pw) {
        pw = words(p.name);
        ownWords.set(p, pw);
      }
      if (sameWords(pw, gw, p.name, g.name)) return false;
    }
    return true;
  });
  return extra.length ? [...own, ...extra] : own;
}
