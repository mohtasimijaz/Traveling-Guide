import { estimatePrice } from './price';
import { cityFor, nearestArea } from './regions';
import type { Category, LatLng, Place } from './types';

/** One element from an Overpass API JSON response. */
export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface Classification {
  category: Category;
  kind: string;
}

const EAT_AMENITIES = ['restaurant', 'fast_food', 'cafe', 'food_court', 'ice_cream'];
const NEED_AMENITIES = ['atm', 'bank', 'pharmacy', 'hospital', 'clinic', 'doctors', 'fuel', 'place_of_worship', 'bus_station', 'police', 'toilets'];
const STAY_TOURISM = ['hotel', 'guest_house', 'hostel', 'motel', 'apartment'];
const VISIT_TOURISM = ['attraction', 'museum', 'viewpoint', 'zoo', 'theme_park', 'gallery', 'aquarium'];

/** Decides which tab a raw OSM place belongs in. Returns null for things we don't list. */
export function classify(tags: Record<string, string>): Classification | null {
  const { amenity, tourism, leisure, shop, historic, natural } = tags;
  if (amenity && EAT_AMENITIES.includes(amenity)) return { category: 'eat', kind: amenity };
  if (tourism && STAY_TOURISM.includes(tourism)) return { category: 'stay', kind: tourism };
  if (tourism && VISIT_TOURISM.includes(tourism)) return { category: 'visit', kind: tourism };
  if (natural === 'beach' || leisure === 'beach_resort') return { category: 'visit', kind: 'beach' };
  if (leisure === 'park' || leisure === 'garden') return { category: 'visit', kind: leisure };
  if (shop === 'mall' || shop === 'department_store') return { category: 'visit', kind: 'mall' };
  if (amenity === 'marketplace') return { category: 'visit', kind: 'marketplace' };
  if (historic && historic !== 'no') return { category: 'visit', kind: 'historic' };
  // Mosques and churches are listed under Essentials so visitors can find a place to pray;
  // famous ones are sights. Some carry tourism=attraction (caught above); others, like Faisal
  // Mosque, only have a Wikidata entry or a heritage listing.
  if (amenity === 'place_of_worship' && (tags.wikidata || tags.heritage)) return { category: 'visit', kind: 'attraction' };
  if (amenity && NEED_AMENITIES.includes(amenity)) return { category: 'need', kind: amenity };
  if (shop === 'mobile_phone' || shop === 'telecommunication') return { category: 'need', kind: 'mobile_shop' };
  if (shop === 'supermarket' || shop === 'convenience') return { category: 'need', kind: shop };
  return null;
}

function pickName(tags: Record<string, string>): string | undefined {
  return (tags['name:en'] || tags.name || tags.brand || tags['name:ur'])?.trim() || undefined;
}

function buildAddress(tags: Record<string, string>): string | undefined {
  const parts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:suburb'] || tags['addr:neighbourhood']]
    .map((p) => p?.trim())
    .filter(Boolean);
  if (tags['addr:full']) return tags['addr:full'].trim();
  return parts.length ? parts.join(', ') : undefined;
}

/** Only keep URLs that are plain http(s); OSM data is user-edited and can hold anything. */
export function safeUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let url = raw.trim().split(/[;\s]/)[0];
  if (!url) return undefined;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    if (!u.hostname.includes('.')) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

/** Normalises Pakistani phone numbers to something `tel:` links can dial. */
export function cleanPhone(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const first = raw.split(/[;,/]/)[0].trim();
  const digits = first.replace(/[^\d+]/g, '');
  const count = digits.replace(/\D/g, '').length;
  if (count < 7 || count > 15) return undefined;
  return digits;
}

export function osmPlaceId(el: Pick<OsmElement, 'type' | 'id'>): string {
  return `osm:${el.type}/${el.id}`;
}

export function elementPosition(el: OsmElement): LatLng | null {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

/**
 * In Pakistan most places tagged "hostel" are student or working-women hostels, not lodging for
 * travellers, so they are only listed when the name says they take guests.
 */
export function isTravellerHostel(name: string, tags: Record<string, string>): boolean {
  return /backpack|guest|inn\b|travel|tourist|lodge|motel|hotel|stay/i.test(name) || tags.backpack === 'yes';
}

/** Converts one OSM element into a Place, or null if it is unnamed, unplaced or not listable. */
export function osmToPlace(el: OsmElement, areaLookup: (p: LatLng) => string = (p) => nearestArea(p)?.name ?? ''): Place | null {
  const tags = el.tags ?? {};
  const cls = classify(tags);
  if (!cls) return null;
  const name = pickName(tags);
  const pos = elementPosition(el);
  if (!name || !pos) return null;
  if (cls.kind === 'hostel' && !isTravellerHostel(name, tags)) return null;
  // Essentials without a name are still useful (an ATM is an ATM), but we skip them for quality.
  const area = tags['addr:suburb'] || tags['addr:neighbourhood'] || areaLookup(pos) || undefined;
  const { city, review } = cityFor(pos, area, tags['addr:city']);
  const estimate = estimatePrice({
    category: cls.category,
    kind: cls.kind,
    name,
    brand: tags.brand,
    cuisine: tags.cuisine,
    area,
    tags,
  });
  return {
    id: osmPlaceId(el),
    name: name.slice(0, 120),
    category: cls.category,
    kind: cls.kind,
    cuisine: tags.cuisine,
    brand: tags.brand,
    area,
    city,
    cityReview: review || undefined,
    address: buildAddress(tags),
    phone: cleanPhone(tags.phone || tags['contact:phone']),
    website: safeUrl(tags.website || tags['contact:website']),
    openingHours: tags.opening_hours,
    wikidata: /^Q\d+$/.test(tags.wikidata ?? '') ? tags.wikidata : undefined,
    lat: pos.lat,
    lng: pos.lng,
    source: 'osm',
    ...estimate,
  };
}

/** Overpass filters for everything the app lists, grouped so one request covers all tabs. */
export const OVERPASS_FILTERS = [
  `["amenity"~"^(${EAT_AMENITIES.join('|')})$"]`,
  `["tourism"~"^(${[...STAY_TOURISM, ...VISIT_TOURISM].join('|')})$"]`,
  `["leisure"~"^(park|garden|beach_resort)$"]["name"]`,
  `["natural"="beach"]["name"]`,
  `["shop"~"^(mall|department_store|mobile_phone|supermarket)$"]["name"]`,
  `["historic"]["name"]`,
  `["amenity"~"^(${NEED_AMENITIES.join('|')}|marketplace)$"]["name"]`,
];

const CATEGORY_FILTERS: Record<Category, string[]> = {
  eat: [OVERPASS_FILTERS[0]],
  stay: [`["tourism"~"^(${STAY_TOURISM.join('|')})$"]`],
  visit: [
    `["tourism"~"^(${VISIT_TOURISM.join('|')})$"]`,
    OVERPASS_FILTERS[2],
    OVERPASS_FILTERS[3],
    `["shop"~"^(mall|department_store)$"]["name"]`,
    OVERPASS_FILTERS[5],
    `["amenity"="marketplace"]["name"]`,
  ],
  need: [`["amenity"~"^(${NEED_AMENITIES.join('|')})$"]["name"]`, `["shop"~"^(mobile_phone|supermarket|convenience)$"]["name"]`],
};

/** Overpass QL for places within `radiusM` of a point. */
export function buildAroundQuery(center: LatLng, radiusM: number, category?: Category, limit = 400): string {
  const r = Math.round(Math.min(Math.max(radiusM, 100), 10000));
  const lat = center.lat.toFixed(6);
  const lng = center.lng.toFixed(6);
  const filters = category ? CATEGORY_FILTERS[category] : OVERPASS_FILTERS;
  const body = filters.map((f) => `  nwr${f}(around:${r},${lat},${lng});`).join('\n');
  return `[out:json][timeout:25];\n(\n${body}\n);\nout tags center ${Math.max(1, Math.floor(limit))};`;
}

/** Overpass QL for every listable place inside a bounding box (used by the import script). */
export function buildBboxQuery(b: { south: number; west: number; north: number; east: number }): string {
  const box = `${b.south},${b.west},${b.north},${b.east}`;
  const body = OVERPASS_FILTERS.map((f) => `  nwr${f}(${box});`).join('\n');
  return `[out:json][timeout:180];\n(\n${body}\n);\nout tags center;`;
}

/** Converts a whole Overpass response, dropping duplicates and unlistable elements. */
/**
 * A busy Overpass server still answers "OK", with no places and a note such as "runtime error: Query
 * timed out". Returns that note when the answer is such a failure, else null.
 */
export function overpassProblem(json: unknown): string | null {
  const j = json as { elements?: unknown[]; remark?: unknown } | null;
  if (!j || typeof j !== 'object') return 'Empty answer from OpenStreetMap';
  const remark = typeof j.remark === 'string' ? j.remark : '';
  const empty = !Array.isArray(j.elements) || j.elements.length === 0;
  if (empty && /error|timed? ?out|out of memory|rate.?limit|too many/i.test(remark)) return remark.slice(0, 200);
  if (!Array.isArray(j.elements)) return 'Unexpected answer from OpenStreetMap';
  return null;
}

export function parseOverpass(json: unknown, areaLookup?: (p: LatLng) => string): Place[] {
  const elements = (json as { elements?: OsmElement[] } | null)?.elements;
  if (!Array.isArray(elements)) return [];
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const el of elements) {
    if (!el || typeof el !== 'object' || typeof el.id !== 'number') continue;
    const place = osmToPlace(el, areaLookup);
    if (place && !seen.has(place.id)) {
      seen.add(place.id);
      out.push(place);
    }
  }
  return out;
}
